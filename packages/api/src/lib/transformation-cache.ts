import type { db as appDb } from "@morpics/db";
import { drizzle } from "@morpics/db/drizzle";
import * as schema from "@morpics/db/schema";

const DELETE_CHUNK_SIZE = 1000;

type AppDb = typeof appDb;

export async function listDerivedObjects(
  bucket: R2Bucket,
  imageKey: string,
): Promise<R2Object[]> {
  const prefix = `${imageKey}/`;
  const objects: R2Object[] = [];
  let cursor: string | undefined;
  do {
    const page = await bucket.list(
      cursor ? { prefix, cursor, limit: 1000 } : { prefix, limit: 1000 },
    );
    objects.push(...page.objects);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return objects;
}

export async function deleteDerivedObjects(
  bucket: R2Bucket,
  imageKey: string,
): Promise<{ count: number; bytes: number }> {
  const objects = await listDerivedObjects(bucket, imageKey);
  let bytes = 0;
  for (const object of objects) {
    bytes += object.size;
  }
  for (let index = 0; index < objects.length; index += DELETE_CHUNK_SIZE) {
    const keys = objects
      .slice(index, index + DELETE_CHUNK_SIZE)
      .map((object) => object.key);
    await bucket.delete(keys);
  }
  return { count: objects.length, bytes };
}

/**
 * Moves all derived objects from one image prefix to another so cached
 * transformations survive a rename. Any stale objects already under the new
 * prefix are removed first; their bytes are reported as removedBytes.
 */
export async function moveDerivedObjects(
  bucket: R2Bucket,
  oldImageKey: string,
  newImageKey: string,
): Promise<{ movedCount: number; removedBytes: number }> {
  if (oldImageKey === newImageKey) {
    return { movedCount: 0, removedBytes: 0 };
  }

  const staleAtDestination = await deleteDerivedObjects(bucket, newImageKey);
  const objects = await listDerivedObjects(bucket, oldImageKey);
  const oldPrefix = `${oldImageKey}/`;
  const newPrefix = `${newImageKey}/`;
  const movedKeys: string[] = [];

  for (const object of objects) {
    const suffix = object.key.slice(oldPrefix.length);
    const source = await bucket.get(object.key);
    if (!source) continue;
    await bucket.put(`${newPrefix}${suffix}`, source.body, {
      httpMetadata: source.httpMetadata,
      customMetadata: source.customMetadata,
    });
    movedKeys.push(object.key);
  }

  for (let index = 0; index < movedKeys.length; index += DELETE_CHUNK_SIZE) {
    await bucket.delete(movedKeys.slice(index, index + DELETE_CHUNK_SIZE));
  }

  return {
    movedCount: movedKeys.length,
    removedBytes: staleAtDestination.bytes,
  };
}

export function findOwnedImagesByKeys(
  database: AppDb,
  keys: string[],
  userId: string,
) {
  if (keys.length === 0) {
    return Promise.resolve([] as { id: string; key: string }[]);
  }
  return database
    .select({ id: schema.image.id, key: schema.image.key })
    .from(schema.image)
    .where(
      drizzle.and(
        drizzle.inArray(schema.image.key, keys),
        drizzle.eq(schema.image.userId, userId),
      ),
    );
}

export async function deleteTransformationsForImages(
  database: AppDb,
  imageIds: string[],
) {
  if (imageIds.length === 0) {
    return [];
  }
  return database
    .delete(schema.transformation)
    .where(drizzle.inArray(schema.transformation.imageId, imageIds))
    .returning({ id: schema.transformation.id });
}
