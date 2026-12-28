import { PGlite } from "@electric-sql/pglite";
import type { db as appDb } from "@morpics/db";
import * as schema from "@morpics/db/schema";
import { drizzle as pgliteDrizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getOwner } from "./utils";

const SCHEMA_SQL = `
CREATE TYPE "tier_enum" AS ENUM ('free', 'starter', 'pro');
CREATE TYPE "image_status_enum" AS ENUM ('pending', 'success', 'failed', 'orphan');
CREATE TABLE "user" (
  "id" text PRIMARY KEY,
  "active_tier" "tier_enum" DEFAULT 'free' NOT NULL
);
CREATE TABLE "organization" (
  "id" text PRIMARY KEY,
  "name" text NOT NULL,
  "slug" text NOT NULL UNIQUE,
  "logo" text,
  "created_at" timestamp NOT NULL,
  "metadata" text
);
CREATE TABLE "member" (
  "id" text PRIMARY KEY,
  "organization_id" text NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE cascade,
  "role" text DEFAULT 'member' NOT NULL,
  "created_at" timestamp NOT NULL
);
CREATE TABLE "images" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "image_key" text NOT NULL UNIQUE,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE cascade,
  "bucket_slug" text NOT NULL REFERENCES "organization"("slug") ON DELETE cascade,
  "status" "image_status_enum" DEFAULT 'pending' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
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

describe("getOwner usage join", () => {
  let client: PGlite;
  let db: ReturnType<typeof pgliteDrizzle<typeof schema>>;
  let queries: string[];

  beforeEach(async () => {
    client = new PGlite();
    queries = [];
    await client.exec(SCHEMA_SQL);
    await client.exec(`
      INSERT INTO "user" (id, active_tier) VALUES ('u1', 'pro'), ('u2', 'free');
      INSERT INTO "organization" (id, name, slug, created_at) VALUES
        ('o1', 'One', 'bucket', now()),
        ('o2', 'Two', 'empty', now());
      INSERT INTO "member" (id, organization_id, user_id, role, created_at) VALUES
        ('m1', 'o1', 'u1', 'owner', now()),
        ('m2', 'o2', 'u2', 'owner', now());
      INSERT INTO "images" (id, image_key, user_id, bucket_slug) VALUES
        ('11111111-1111-1111-1111-111111111111', 'bucket/photo', 'u1', 'bucket'),
        ('22222222-2222-2222-2222-222222222222', 'empty/photo', 'u2', 'empty');
      INSERT INTO "usage" (id, user_id, bandwidth, transformations, cycle_end)
        VALUES ('usage-1', 'u1', 123, 4, now() + interval '1 month');
    `);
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

  it("returns usage in the same single query when the row exists", async () => {
    queries = [];
    const owner = await getOwner(
      { bucketSlug: "bucket", key: "photo" },
      db as unknown as typeof appDb,
    );

    expect(queries).toHaveLength(1);
    expect(owner?.owner.userId).toBe("u1");
    expect(owner?.user.activeTier).toBe("pro");
    expect(owner?.img.id).toBe("11111111-1111-1111-1111-111111111111");
    expect(owner?.usage?.bandwidth).toBe(123);
    expect(owner?.usage?.transformations).toBe(4);
  });

  it("keeps a missing usage row as null without hiding the image", async () => {
    queries = [];
    const owner = await getOwner(
      { bucketSlug: "empty", key: "photo" },
      db as unknown as typeof appDb,
    );

    expect(queries).toHaveLength(1);
    expect(owner?.owner.userId).toBe("u2");
    expect(owner?.usage).toBeNull();
  });

  it("returns null for missing organization or image", async () => {
    const owner = await getOwner(
      { bucketSlug: "bucket", key: "missing" },
      db as unknown as typeof appDb,
    );
    expect(owner).toBeNull();
  });
});
