import { PGlite } from "@electric-sql/pglite";
import * as schema from "@morpics/db/schema";
import { eq } from "drizzle-orm";
import { drizzle as pgliteDrizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildPendingImagesUpsert, pendingImageRows } from "./pending-images";

const SCHEMA_SQL = `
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
`;

describe("pending image bulk upsert", () => {
  let client: PGlite;
  let db: ReturnType<typeof pgliteDrizzle<typeof schema>>;
  let queries: string[];

  beforeEach(async () => {
    client = new PGlite();
    queries = [];
    await client.exec(
      `CREATE TYPE "image_status_enum" AS ENUM ('pending', 'success', 'failed', 'orphan');`,
    );
    await client.exec(SCHEMA_SQL);
    await client.exec(
      `INSERT INTO "user" (id) VALUES ('u1'), ('u2');
       INSERT INTO "organization" (id, slug) VALUES ('o1', 'bucket');`,
    );
    const query = client.query.bind(client);
    client.query = (async (...args: Parameters<PGlite["query"]>) => {
      queries.push(String(args[0]));
      return query(...args);
    }) as PGlite["query"];
    db = pgliteDrizzle(client, { schema });
  });

  afterEach(async () => {
    await client.close();
  });

  it("prefixes and dedupes keys before SQL", () => {
    const rows = pendingImageRows({
      keys: ["a.png", "a.png", "b.png"],
      bucket: "bucket",
      userId: "u1",
    });
    expect(rows.map((row) => row.key)).toEqual([
      "bucket/a.png",
      "bucket/b.png",
    ]);
  });

  it("emits one insert statement for all keys", () => {
    const query = buildPendingImagesUpsert(db, {
      keys: ["a.png", "b.png", "c.png"],
      bucket: "bucket",
      userId: "u1",
    });
    const { sql } = query.toSQL();
    expect(sql).toContain('insert into "images"');
    expect(sql).toContain("values (");
    expect(sql).toContain('on conflict ("image_key") do update set');
    expect(sql).toContain("excluded.image_key");
    expect(sql).toContain('"images"."user_id" = $');
    expect(sql.match(/insert into/gi)).toHaveLength(1);
  });

  it("runs one query, keeps full keys on conflict, and refuses another user's key", async () => {
    queries = [];
    const first = await buildPendingImagesUpsert(db, {
      keys: ["a.png", "a.png", "b.png"],
      bucket: "bucket",
      userId: "u1",
    });
    expect(first.map((row) => row.key)).toEqual([
      "bucket/a.png",
      "bucket/b.png",
    ]);
    expect(queries).toHaveLength(1);

    queries = [];
    const second = await buildPendingImagesUpsert(db, {
      keys: ["a.png"],
      bucket: "bucket",
      userId: "u1",
    });
    expect(second).toHaveLength(1);
    expect(second[0]?.key).toBe("bucket/a.png");
    expect(queries).toHaveLength(1);

    queries = [];
    const takeover = await buildPendingImagesUpsert(db, {
      keys: ["a.png"],
      bucket: "bucket",
      userId: "u2",
    });
    expect(takeover).toEqual([]);
    expect(queries).toHaveLength(1);

    const rows = await db
      .select({ key: schema.image.key, userId: schema.image.userId })
      .from(schema.image)
      .where(eq(schema.image.key, "bucket/a.png"));
    expect(rows).toEqual([{ key: "bucket/a.png", userId: "u1" }]);
  });
});
