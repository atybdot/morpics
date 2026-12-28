import type { db as appDb } from "@morpics/db";
import { drizzle } from "@morpics/db/drizzle";
import * as schema from "@morpics/db/schema";

type AppDb = typeof appDb;

function usageDeltaQuery(
  database: AppDb,
  {
    userId,
    metric,
    delta,
  }: { userId: string; metric: "storage" | "cache"; delta: number },
) {
  const field = schema.usage[metric];
  return database
    .update(schema.usage)
    .set({ [metric]: drizzle.sql`${field} + ${delta}` })
    .where(drizzle.eq(schema.usage.userId, userId))
    .returning();
}

export function updateStatusFailedBatch(
  database: AppDb,
  { key, userId, size }: { key: string; userId: string; size: number },
) {
  return database.batch([
    database
      .delete(schema.image)
      .where(drizzle.eq(schema.image.key, key))
      .returning(),
    usageDeltaQuery(database, {
      userId,
      metric: "storage",
      delta: -size,
    }),
  ]);
}

export function updateStatusSuccessBatch(
  database: AppDb,
  { key, userId, size }: { key: string; userId: string; size: number },
) {
  return database.batch([
    database
      .update(schema.image)
      .set({ uploadingStatus: "success" })
      .where(drizzle.eq(schema.image.key, key))
      .returning(),
    usageDeltaQuery(database, {
      userId,
      metric: "storage",
      delta: size,
    }),
  ]);
}

export function renameImageBatch(
  database: AppDb,
  { imageId, newKey }: { imageId: string; newKey: string },
) {
  return database.batch([
    database
      .update(schema.image)
      .set({ key: newKey })
      .where(drizzle.eq(schema.image.id, imageId)),
    database
      .update(schema.transformation)
      .set({ key: newKey })
      .where(drizzle.eq(schema.transformation.imageId, imageId)),
  ]);
}

export function replaceImageTagsBatch(
  database: AppDb,
  {
    imageId,
    tags,
  }: {
    imageId: string;
    tags: { imageId: string; tagId: string; value: string }[];
  },
) {
  return database.batch([
    database
      .delete(schema.imageTags)
      .where(drizzle.eq(schema.imageTags.imageId, imageId)),
    database.insert(schema.imageTags).values(tags).onConflictDoNothing(),
  ]);
}
