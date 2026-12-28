import { imageStatusEnum } from "@morpics/db/schema";
import z from "zod";

/**
 * Inputs for the image mutations and queries in `@morpics/api`.
 * These are data shapes only, handlers live in the api package.
 */

export const uploadKeySchema = z
  .string()
  .min(1, "Key must not be empty")
  .refine((key) => !key.includes("/"), "Key must not contain /");

export const presignedUploadSchema = z.object({
  keys: uploadKeySchema.array().min(1),
  bucket: z.string("bucket name"),
  bucketId: z.string("bucket id"),
});

export const updateImageStatusSchema = z.object({
  imageKey: z.string().min(1),
  status: z.enum(imageStatusEnum.enumValues),
  size: z.number().min(1),
});

export const createTagSchema = z.object({
  name: z.string().min(1),
  imgId: z.string().min(1),
});

export const deleteImageSchema = z.object({
  key: z.string().min(1),
});

export const listImagesSchema = z.object({
  bucketId: z.string().min(1),
  bucket: z.string().min(1),
  take: z.number().min(1).max(100).default(25).optional(),

  offset: z.number().min(0).default(0).optional(),
});

export const getImageSchema = z.object({
  bucketId: z.string().min(1),
  key: z.string().min(1),
  bucket: z.string().min(1),
});

/**
 * Legacy shapes that used to live in the api package's schemas module.
 * Nothing imports them today, kept so the move is a pure relocation.
 */
export const mutateImageStatusSchema = {
  input: z.object({
    imageKey: z.string().min(1).array(),
    status: z.enum(imageStatusEnum.enumValues),
  }),
};
export const mutateImageStatusSchemaSingle = {
  input: z.object({
    imageKey: z.string().min(1),
    status: z.enum(imageStatusEnum.enumValues),
  }),
};
export const transformationSchema = {};
