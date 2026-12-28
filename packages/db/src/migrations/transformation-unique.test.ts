import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { transformation } from "../schema/transformation";

const migration = readFileSync(
  new URL("./0019_unique_transformation_cache.sql", import.meta.url),
  "utf8",
);

describe("transformation cache uniqueness migration", () => {
  it("marks the cache lookup index unique in Drizzle schema", () => {
    const config = getTableConfig(transformation);
    const index = config.indexes.find(
      (item) => item.config.name === "transformation_cache_lookup_idx",
    );
    expect(index?.config.unique).toBe(true);
    expect(index?.config.columns.map((column) => column.name)).toEqual([
      "bucket_slug",
      "img_key",
      "transformation_query",
    ]);
  });

  it("dedupes existing rows and rejects duplicate cache keys", async () => {
    const client = new PGlite();
    await client.exec(`
      CREATE TABLE "transformation" (
        "id" uuid PRIMARY KEY,
        "image_id" uuid NOT NULL,
        "img_key" text NOT NULL,
        "bucket_slug" text NOT NULL,
        "transformation_query" text NOT NULL,
        "created_at" timestamp with time zone DEFAULT now() NOT NULL
      );
      CREATE INDEX "transformation_cache_lookup_idx"
        ON "transformation" ("bucket_slug", "img_key", "transformation_query");
      INSERT INTO "transformation"
        (id, image_id, img_key, bucket_slug, transformation_query, created_at)
      VALUES
        ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000010', 'bucket/a', 'bucket', 'w=100', '2026-01-01'),
        ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000010', 'bucket/a', 'bucket', 'w=100', '2026-01-02'),
        ('00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000010', 'bucket/a', 'bucket', 'w=100', '2026-01-02'),
        ('00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000010', 'bucket/a', 'bucket', 'w=200', '2026-01-01');
    `);

    for (const statement of migration.split("--> statement-breakpoint")) {
      const trimmed = statement.trim();
      if (trimmed) await client.exec(trimmed);
    }

    const rows = await client.query<{ id: string }>(
      `SELECT id::text FROM "transformation" ORDER BY id`,
    );
    expect(rows.rows.map((row) => row.id)).toEqual([
      "00000000-0000-0000-0000-000000000001",
      "00000000-0000-0000-0000-000000000004",
    ]);

    await expect(
      client.exec(`
        INSERT INTO "transformation"
          (id, image_id, img_key, bucket_slug, transformation_query)
        VALUES
          ('00000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000010', 'bucket/a', 'bucket', 'w=100');
      `),
    ).rejects.toThrow();
    await client.close();
  }, 30_000);
});
