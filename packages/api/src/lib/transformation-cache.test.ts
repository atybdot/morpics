import { PGlite } from "@electric-sql/pglite";
import type { db as appDb } from "@morpics/db";
import * as schema from "@morpics/db/schema";
import { drizzle as pgliteDrizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  deleteDerivedObjects,
  deleteTransformationsForImages,
  findOwnedImagesByKeys,
  moveDerivedObjects,
} from "./transformation-cache";

type StoredObject = {
  body: Uint8Array;
  httpMetadata?: R2HTTPMetadata;
  customMetadata?: Record<string, string>;
};

class FakeR2Bucket {
  store = new Map<string, StoredObject>();
  pageSize = 2;
  deleteCalls: string[][] = [];

  seed(key: string, size: number, metadata?: Partial<StoredObject>) {
    this.store.set(key, {
      body: new Uint8Array(size),
      httpMetadata: metadata?.httpMetadata,
      customMetadata: metadata?.customMetadata,
    });
  }

  keys() {
    return [...this.store.keys()].sort();
  }

  async list(options?: R2ListOptions) {
    const prefix = options?.prefix ?? "";
    const matching = this.keys().filter((key) => key.startsWith(prefix));
    const start = options?.cursor ? Number(options.cursor) : 0;
    const limit = Math.min(options?.limit ?? 1000, this.pageSize);
    const pageKeys = matching.slice(start, start + limit);
    const next = start + pageKeys.length;
    const truncated = next < matching.length;
    return {
      objects: pageKeys.map((key) => {
        const value = this.store.get(key);
        if (!value) throw new Error(`missing ${key}`);
        return {
          key,
          size: value.body.byteLength,
          httpMetadata: value.httpMetadata,
          customMetadata: value.customMetadata,
        } as R2Object;
      }),
      delimitedPrefixes: [],
      ...(truncated
        ? { truncated: true, cursor: String(next) }
        : { truncated: false }),
    };
  }

  async get(key: string) {
    const value = this.store.get(key);
    if (!value) return null;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(value.body);
        controller.close();
      },
    });
    return {
      key,
      size: value.body.byteLength,
      body,
      httpMetadata: value.httpMetadata,
      customMetadata: value.customMetadata,
    } as unknown as R2ObjectBody;
  }

  async put(
    key: string,
    value: ReadableStream | ArrayBuffer | ArrayBufferView | string | Blob,
    options?: R2PutOptions,
  ) {
    let bytes: Uint8Array;
    if (value instanceof ReadableStream) {
      bytes = new Uint8Array(await new Response(value).arrayBuffer());
    } else if (typeof value === "string") {
      bytes = new TextEncoder().encode(value);
    } else if (value instanceof Blob) {
      bytes = new Uint8Array(await value.arrayBuffer());
    } else if (value instanceof ArrayBuffer) {
      bytes = new Uint8Array(value);
    } else {
      bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    }
    this.store.set(key, {
      body: bytes,
      httpMetadata: options?.httpMetadata as R2HTTPMetadata | undefined,
      customMetadata: options?.customMetadata,
    });
    return { key, size: bytes.byteLength } as R2Object;
  }

  async delete(keys: string | string[]) {
    const list = typeof keys === "string" ? [keys] : keys;
    this.deleteCalls.push(list);
    for (const key of list) {
      this.store.delete(key);
    }
  }

  asBucket() {
    return this as unknown as R2Bucket;
  }
}

describe("transformation cache cleanup", () => {
  let bucket: FakeR2Bucket;

  beforeEach(() => {
    bucket = new FakeR2Bucket();
  });

  it("paginates and deletes every derived object under the image prefix", async () => {
    bucket.seed("bucket/photo", 100);
    for (let index = 0; index < 5; index += 1) {
      bucket.seed(`bucket/photo/w=${index}`, 10 + index, {
        httpMetadata: { contentType: "image/jpeg" },
        customMetadata: { source: "test" },
      });
    }
    bucket.seed("bucket/other/w=1", 40);

    const result = await deleteDerivedObjects(
      bucket.asBucket(),
      "bucket/photo",
    );
    expect(result).toEqual({ count: 5, bytes: 60 });
    expect(bucket.store.has("bucket/photo")).toBe(true);
    expect(bucket.store.has("bucket/other/w=1")).toBe(true);
    expect(bucket.keys()).toEqual(["bucket/other/w=1", "bucket/photo"]);
    expect(bucket.deleteCalls.flat().sort()).toEqual([
      "bucket/photo/w=0",
      "bucket/photo/w=1",
      "bucket/photo/w=2",
      "bucket/photo/w=3",
      "bucket/photo/w=4",
    ]);
  });

  it("moves derived objects to the new prefix and clears stale destination objects", async () => {
    bucket.seed("bucket/old", 50);
    bucket.seed("bucket/old/w=100", 20, {
      httpMetadata: { contentType: "image/webp" },
      customMetadata: { a: "1" },
    });
    bucket.seed("bucket/old/w=200", 30);
    bucket.seed("bucket/new/w=999", 77);

    const result = await moveDerivedObjects(
      bucket.asBucket(),
      "bucket/old",
      "bucket/new",
    );
    expect(result).toEqual({ movedCount: 2, removedBytes: 77 });
    expect(bucket.keys()).toEqual([
      "bucket/new/w=100",
      "bucket/new/w=200",
      "bucket/old",
    ]);
    expect(bucket.store.get("bucket/new/w=100")?.body.byteLength).toBe(20);
    expect(bucket.store.get("bucket/new/w=100")?.customMetadata).toEqual({
      a: "1",
    });
  });
});

describe("transformation cache DB helpers", () => {
  let client: PGlite;
  let db: ReturnType<typeof pgliteDrizzle<typeof schema>>;

  beforeEach(async () => {
    client = new PGlite();
    await client.exec(`
      CREATE TYPE "image_status_enum" AS ENUM ('pending', 'success', 'failed', 'orphan');
      CREATE TABLE "user" ("id" text PRIMARY KEY);
      CREATE TABLE "organization" ("id" text PRIMARY KEY, "slug" text NOT NULL UNIQUE);
      CREATE TABLE "images" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "image_key" text NOT NULL UNIQUE,
        "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE cascade,
        "bucket_slug" text NOT NULL REFERENCES "organization"("slug") ON DELETE cascade,
        "status" "image_status_enum" DEFAULT 'pending' NOT NULL,
        "created_at" timestamp with time zone DEFAULT now() NOT NULL,
        "updated_at" timestamp with time zone DEFAULT now() NOT NULL
      );
      CREATE TABLE "transformation" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "image_id" uuid NOT NULL REFERENCES "images"("id") ON DELETE cascade,
        "img_key" text NOT NULL,
        "bucket_slug" text NOT NULL,
        "transformation_query" text NOT NULL,
        "created_at" timestamp with time zone DEFAULT now() NOT NULL
      );
      INSERT INTO "user" (id) VALUES ('u1'), ('u2');
      INSERT INTO "organization" (id, slug) VALUES ('o1', 'bucket');
      INSERT INTO "images" (id, image_key, user_id, bucket_slug) VALUES
        ('11111111-1111-1111-1111-111111111111', 'bucket/a', 'u1', 'bucket'),
        ('22222222-2222-2222-2222-222222222222', 'bucket/b', 'u2', 'bucket');
      INSERT INTO "transformation" (image_id, img_key, bucket_slug, transformation_query) VALUES
        ('11111111-1111-1111-1111-111111111111', 'bucket/a', 'bucket', 'w=10'),
        ('22222222-2222-2222-2222-222222222222', 'bucket/b', 'bucket', 'w=10');
    `);
    db = pgliteDrizzle(client, { schema });
  });

  afterEach(async () => {
    await client.close();
  });

  it("only finds keys owned by the caller and deletes only their cache rows", async () => {
    const database = db as unknown as typeof appDb;
    const owned = await findOwnedImagesByKeys(
      database,
      ["bucket/a", "bucket/b"],
      "u1",
    );
    expect(owned).toEqual([
      { id: "11111111-1111-1111-1111-111111111111", key: "bucket/a" },
    ]);

    const deleted = await deleteTransformationsForImages(
      database,
      owned.map((row) => row.id),
    );
    expect(deleted).toHaveLength(1);

    const remaining = await db
      .select({ key: schema.transformation.key })
      .from(schema.transformation);
    expect(remaining).toEqual([{ key: "bucket/b" }]);
  });
});
