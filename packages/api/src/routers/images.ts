import { env } from "cloudflare:workers";
import { r2Client } from "@morpics/buckets/server";
import { generatePreSignedURL, toSlug } from "@morpics/buckets/utils";
import {
  createTagSchema,
  deleteImageSchema,
  getImageSchema,
  listImagesSchema,
  presignedUploadSchema,
  updateImageStatusSchema,
} from "@morpics/contracts";
import { db } from "@morpics/db";
import { drizzle } from "@morpics/db/drizzle";
import { usageHelpers } from "@morpics/db/helpers/usage";
import * as schema from "@morpics/db/schema";
import type { UserTier } from "@morpics/db/schema/constants";
import { imageInfoSchema, updateInfoSchema } from "@morpics/db/zod";
import { protectedProcedure } from "..";
import {
  renameImageBatch,
  replaceImageTagsBatch,
  updateStatusFailedBatch,
  updateStatusSuccessBatch,
} from "../lib/image-writes";
import {
  buildPendingImagesUpsert,
  pendingImageRows,
} from "../lib/pending-images";
import {
  deleteDerivedObjects,
  deleteTransformationsForImages,
  findOwnedImagesByKeys,
  moveDerivedObjects,
} from "../lib/transformation-cache";

const mutations = {
  getPreSignedUrl: protectedProcedure
    .route({
      path: "/image/singed-url",
    })
    .input(presignedUploadSchema)
    .handler(async ({ input, context: { session }, errors }) => {
      const canUploadImage = usageHelpers.canUseWithUsage({
        usage: session.usage,
        userTier: session.user.activeTier as UserTier,
        metric: "storage",
      });
      if (!canUploadImage) {
        throw errors.QUOTA_EXHAUST({ data: { metric: "storage" } });
      }
      const rows = pendingImageRows({
        keys: input.keys,
        bucket: input.bucket,
        userId: session.user.id,
      });
      if (rows.length === 0) {
        throw new Error("Failed to create any images");
      }

      const existing = await findOwnedImagesByKeys(
        db,
        rows.map((row) => row.key),
        session.user.id,
      );
      if (existing.length > 0) {
        const deleted = await Promise.all(
          existing.map((img) => deleteDerivedObjects(env.IMAGES, img.key)),
        );
        const freedBytes = deleted.reduce(
          (total, item) => total + item.bytes,
          0,
        );
        await deleteTransformationsForImages(
          db,
          existing.map((img) => img.id),
        );
        if (freedBytes > 0) {
          await usageHelpers.decrementMetric({
            userId: session.user.id,
            metric: "cache",
            value: freedBytes,
          });
        }
      }

      const imagesCreated = await buildPendingImagesUpsert(db, {
        keys: input.keys,
        bucket: input.bucket,
        userId: session.user.id,
      });

      if (imagesCreated.length === 0) {
        throw new Error("Failed to create any images");
      }

      const { urls: singedURL } = await generatePreSignedURL({
        keys: imagesCreated.map((img) => img.key),
        client: r2Client,
        bucketName: env.R2_BUCKET_NAME,
      });

      return singedURL;
    }),

  "update-status": protectedProcedure
    .route({ method: "PATCH", path: "/image/status" })
    .input(updateImageStatusSchema)
    .handler(async ({ input: { imageKey: key, status, size }, context }) => {
      if (status === "failed") {
        const [delImg] = await updateStatusFailedBatch(db, {
          key,
          userId: context.session.user.id,
          size,
        });
        const derived = await deleteDerivedObjects(env.IMAGES, key);
        await env.IMAGES.delete(key);
        if (derived.bytes > 0) {
          await usageHelpers.decrementMetric({
            userId: context.session.user.id,
            metric: "cache",
            value: derived.bytes,
          });
        }
        return delImg;
      }
      if (status === "success") {
        const [updImg] = await updateStatusSuccessBatch(db, {
          key,
          userId: context.session.user.id,
          size,
        });
        return updImg;
      }
      return await db
        .update(schema.image)
        .set({ uploadingStatus: status })
        .where(drizzle.eq(schema.image.key, key))
        .returning();
    }),

  updateInfo: protectedProcedure
    .route({ method: "PATCH", path: "/image/info" })
    .input(updateInfoSchema)
    .handler(async ({ input: { altTxt, tags, ...restInput } }) => {
      const metadataUpdate = await db
        .update(schema.metadata)
        .set({
          altText: altTxt,
          ...restInput,
        })
        .where(drizzle.eq(schema.metadata.imageId, restInput.imgId))
        .returning();
      let imgKey: string | undefined;
      if (restInput.key) {
        const res = await db.query.image.findFirst({
          where: (f) => drizzle.eq(f.id, restInput.imgId),
        });
        if (res) {
          const newKey = `${res.bucket_slug}/${toSlug(restInput.key)}`;
          imgKey = res.key;
          if (newKey !== res.key) {
            const r2Old = await env.IMAGES.get(res.key);

            if (r2Old) {
              await env.IMAGES.put(newKey, r2Old.body, {
                httpMetadata: r2Old.httpMetadata,
                customMetadata: r2Old.customMetadata,
              });
              const moved = await moveDerivedObjects(
                env.IMAGES,
                res.key,
                newKey,
              );
              if (moved.removedBytes > 0) {
                await usageHelpers.decrementMetric({
                  userId: res.userId,
                  metric: "cache",
                  value: moved.removedBytes,
                });
              }
              await renameImageBatch(db, {
                imageId: restInput.imgId,
                newKey,
              });

              imgKey = newKey;
              // Delete old image from R2
              await env.IMAGES.delete(res.key);
            } else {
              console.log("[R2 ERROR] Unable to find old image in R2");
            }
          }
        }
      }

      // Handle tags: delete all existing and insert new ones
      if (tags !== undefined) {
        if (tags.length > 0) {
          await replaceImageTagsBatch(db, {
            imageId: restInput.imgId,
            tags: tags.map((tag) => ({
              imageId: restInput.imgId,
              tagId: tag.id,
              value: tag.value,
            })),
          });
        } else {
          await db
            .delete(schema.imageTags)
            .where(drizzle.eq(schema.imageTags.imageId, restInput.imgId));
        }
      }

      return {
        imgKey,
        metadataUpdate,
      };
    }),

  createInfo: protectedProcedure
    .route({ path: "/image/info" })
    .input(imageInfoSchema)
    .handler(async ({ input }) => {
      return db
        .insert(schema.metadata)
        .values({
          ...input,
        })
        .onConflictDoUpdate({ target: schema.metadata.id, set: { ...input } })
        .returning();
    }),
  createTag: protectedProcedure
    .route({ path: "/image/info/tag" })
    .input(createTagSchema)
    .handler(async ({ input }) => {
      const [tag] = await db
        .insert(schema.tag)
        .values({ name: input.name })
        .onConflictDoUpdate({
          target: schema.tag.name,
          set: { name: input.name },
        })
        .returning();

      if (!tag) {
        throw new Error("Failed to create tag");
      }

      const [imageTag] = await db
        .insert(schema.imageTags)
        .values({
          tagId: tag.id,
          imageId: input.imgId,
          value: input.name,
        })
        .onConflictDoNothing()
        .returning();

      return { tag, imageTag };
    }),
  delete: protectedProcedure
    .route({ method: "DELETE", path: "/image" })
    .input(deleteImageSchema)
    .handler(async ({ input, context }) => {
      const [dbImg, r2img] = await Promise.all([
        db.query.image.findFirst({
          where: (f, o) => o.and(o.eq(f.key, input.key)),
          columns: { key: true, bucket_slug: true, userId: true, id: true },
        }),
        env.IMAGES.head(input.key),
      ]);

      const derived = await deleteDerivedObjects(env.IMAGES, input.key);
      const usageUserId = dbImg?.userId ?? context.session.user.id;
      const deleteImgPromise = [];
      if (dbImg) {
        deleteImgPromise.push(
          db
            .delete(schema.image)
            .where(drizzle.eq(schema.image.id, dbImg.id))
            .returning(),
        );
      }
      if (r2img) {
        deleteImgPromise.push(
          usageHelpers.decrementMetric({
            userId: usageUserId,
            metric: "storage",
            value: r2img.size,
          }),
        );
        deleteImgPromise.push(env.IMAGES.delete(input.key));
      }
      if (derived.bytes > 0) {
        deleteImgPromise.push(
          usageHelpers.decrementMetric({
            userId: usageUserId,
            metric: "cache",
            value: derived.bytes,
          }),
        );
      }
      const t = await Promise.all(deleteImgPromise);
      return t;
    }),
};

const queries = {
  all: protectedProcedure
    .route({ method: "GET", path: "/image/all" })
    .input(listImagesSchema)
    .handler(async ({ input }) => {
      const imgs = await db.query.image.findMany({
        where: (f, o) =>
          o.and(
            o.eq(f.bucket_slug, input.bucket),
            o.eq(f.uploadingStatus, "success"),
          ),
        columns: {
          key: true,
          createdAt: true,
          userId: true,
          bucket_slug: true,
        },
      });
      const allDBImgsP = imgs.map((img) => ({
        ...img,

        url: `${env.BACKEND_URL}/${img.key}`,
      }));

      return allDBImgsP;
    }),
  get: protectedProcedure
    .route({ method: "GET", path: "/image" })
    .input(getImageSchema)
    .handler(async ({ input }) => {
      const [img, allOrgTags] = await Promise.all([
        db.query.image.findFirst({
          where: (f, o) =>
            o.and(o.eq(f.bucket_slug, input.bucket), o.eq(f.key, input.key)),
          with: {
            metadata: true,
            imageTags: {
              with: {
                tag: true,
              },
            },
          },
        }),
        // Get all tags used in this organization
        db.query.tag.findMany({
          where: (t, o) =>
            o.inArray(
              t.id,
              db
                .selectDistinct({ tagId: schema.imageTags.tagId })
                .from(schema.imageTags)
                .innerJoin(
                  schema.image,
                  drizzle.eq(schema.imageTags.imageId, schema.image.id),
                )
                .where(drizzle.eq(schema.image.bucket_slug, input.bucket)),
            ),
        }),
      ]);
      if (!img) {
        return null;
      }

      return {
        ...img,
        url: `${env.BACKEND_URL}/${input.key}`,
        allOrgTags,
      };
    }),
};

export const imagesRoute = { ...mutations, ...queries };
