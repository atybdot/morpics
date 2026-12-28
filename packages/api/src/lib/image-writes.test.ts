import { PGlite } from "@electric-sql/pglite";
import type { db as appDb } from "@morpics/db";
import * as schema from "@morpics/db/schema";
import { drizzle as pgliteDrizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  renameImageBatch,
  replaceImageTagsBatch,
  updateStatusFailedBatch,
  updateStatusSuccessBatch,
} from "./image-writes";

type QueryLike = { toSQL: () => { sql: string } };

const SCHEMA_SQL = `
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
CREATE TABLE "tags" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL, "name" text NOT NULL UNIQUE, "created_at" timestamp with time zone DEFAULT now() NOT NULL);
CREATE TABLE "image_tags" (
  "image_id" uuid NOT NULL REFERENCES "images"("id") ON DELETE cascade,
  "tag_id" uuid NOT NULL REFERENCES "tags"("id") ON DELETE cascade,
  "value" text NOT NULL,
  PRIMARY KEY ("image_id", "tag_id")
);
CREATE TABLE "usage" (
  "id" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE cascade,
  "transformations" integer DEFAULT 0 NOT NULL,
  "storage" integer DEFAULT 0 NOT NULL,
  "cache" integer DEFAULT 0 NOT NULL,
  "buckets" integer DEFAULT 0 NOT NULL,
  "seats" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "bandwidth" integer DEFAULT 0 NOT NULL,
  "cycle_start" timestamp DEFAULT now() NOT NULL,
  "cycle_end" timestamp NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
`;

describe("image write batches", () => {
  let client: PGlite;
  let db: ReturnType<typeof pgliteDrizzle<typeof schema>>;
  let batchCalls: string[][];

  beforeEach(async () => {
    client = new PGlite();
    batchCalls = [];
    await client.exec(SCHEMA_SQL);
    await client.exec(`
      INSERT INTO "user" (id) VALUES ('u1');
      INSERT INTO "organization" (id, slug) VALUES ('o1', 'bucket');
      INSERT INTO "images" (id, image_key, user_id, bucket_slug) VALUES
        ('11111111-1111-1111-1111-111111111111', 'bucket/photo', 'u1', 'bucket');
      INSERT INTO "transformation" (image_id, img_key, bucket_slug, transformation_query) VALUES
        ('11111111-1111-1111-1111-111111111111', 'bucket/photo', 'bucket', 'w=100');
      INSERT INTO "tags" (id, name) VALUES
        ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'tag-a'),
        ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'tag-b');
      INSERT INTO "image_tags" (image_id, tag_id, value) VALUES
        ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'tag-a');
      INSERT INTO "usage" (id, user_id, storage, cycle_end)
        VALUES ('usage-1', 'u1', 100, now() + interval '1 month');
    `);
    db = pgliteDrizzle(client, { schema });
    Object.assign(db, {
      batch: (queries: QueryLike[]) => {
        batchCalls.push(queries.map((query) => query.toSQL().sql));
        return Promise.all(queries);
      },
    });
  });

  afterEach(async () => {
    await client.close();
  });

  it("updates status and increments storage in one batch", async () => {
    const [rows] = await updateStatusSuccessBatch(
      db as unknown as typeof appDb,
      { key: "bucket/photo", userId: "u1", size: 50 },
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.uploadingStatus).toBe("success");
    expect(batchCalls).toHaveLength(1);
    expect(batchCalls[0]).toHaveLength(2);
    expect(batchCalls[0]?.[0]).toContain('update "images"');
    expect(batchCalls[0]?.[1]).toContain('update "usage"');

    const [usage] = await db.query.usage.findMany({
      where: (f, o) => o.eq(f.userId, "u1"),
    });
    expect(usage?.storage).toBe(150);
  });

  it("deletes a failed image and decrements storage in one batch", async () => {
    const [rows] = await updateStatusFailedBatch(
      db as unknown as typeof appDb,
      { key: "bucket/photo", userId: "u1", size: 40 },
    );
    expect(rows).toHaveLength(1);
    expect(batchCalls).toHaveLength(1);
    expect(batchCalls[0]).toHaveLength(2);
    expect(batchCalls[0]?.[0]).toContain('delete from "images"');
    expect(batchCalls[0]?.[1]).toContain('update "usage"');

    const remaining = await db.select().from(schema.image);
    expect(remaining).toEqual([]);
    const [usage] = await db.query.usage.findMany({
      where: (f, o) => o.eq(f.userId, "u1"),
    });
    expect(usage?.storage).toBe(60);
  });

  it("renames image and transformation keys in one batch", async () => {
    await renameImageBatch(db as unknown as typeof appDb, {
      imageId: "11111111-1111-1111-1111-111111111111",
      newKey: "bucket/renamed",
    });
    expect(batchCalls).toHaveLength(1);
    expect(batchCalls[0]).toHaveLength(2);
    expect(batchCalls[0]?.[0]).toContain('update "images"');
    expect(batchCalls[0]?.[1]).toContain('update "transformation"');

    const [imageRow] = await db.select().from(schema.image);
    const [transformationRow] = await db.select().from(schema.transformation);
    expect(imageRow?.key).toBe("bucket/renamed");
    expect(transformationRow?.key).toBe("bucket/renamed");
  });

  it("replaces image tags delete and insert in one batch", async () => {
    await replaceImageTagsBatch(db as unknown as typeof appDb, {
      imageId: "11111111-1111-1111-1111-111111111111",
      tags: [
        {
          imageId: "11111111-1111-1111-1111-111111111111",
          tagId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
          value: "tag-b",
        },
      ],
    });
    expect(batchCalls).toHaveLength(1);
    expect(batchCalls[0]).toHaveLength(2);
    expect(batchCalls[0]?.[0]).toContain('delete from "image_tags"');
    expect(batchCalls[0]?.[1]).toContain('insert into "image_tags"');

    const tags = await db.select().from(schema.imageTags);
    expect(tags).toEqual([
      {
        imageId: "11111111-1111-1111-1111-111111111111",
        tagId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
        value: "tag-b",
      },
    ]);
  });
});
