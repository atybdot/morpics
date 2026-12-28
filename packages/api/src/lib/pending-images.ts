import type { db as appDb } from "@morpics/db";
import { drizzle } from "@morpics/db/drizzle";
import * as schema from "@morpics/db/schema";

type PendingImagesDb = typeof appDb;

export function pendingImageRows({
  keys,
  bucket,
  userId,
}: {
  keys: string[];
  bucket: string;
  userId: string;
}): (typeof schema.image.$inferInsert)[] {
  const fullKeys = new Set(keys.map((key) => `${bucket}/${key}`));
  return [...fullKeys].map((key) => ({
    key,
    userId,
    bucket_slug: bucket,
    uploadingStatus: "pending" as const,
  }));
}

/**
 * One statement for every pending image row. Conflicting keys owned by the
 * caller are kept; keys owned by another user are not updated and are not
 * returned, so no signed URL is issued for them.
 */
export function buildPendingImagesUpsert(
  db: PendingImagesDb,
  args: { keys: string[]; bucket: string; userId: string },
) {
  const rows = pendingImageRows(args);
  if (rows.length === 0) {
    throw new Error("Failed to create any images");
  }
  return db
    .insert(schema.image)
    .values(rows)
    .onConflictDoUpdate({
      target: schema.image.key,
      set: { key: drizzle.sql`excluded.image_key` },
      setWhere: drizzle.eq(schema.image.userId, args.userId),
    })
    .returning();
}
