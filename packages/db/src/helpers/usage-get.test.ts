import { PGlite } from "@electric-sql/pglite";
import type { db as appDb } from "@morpics/db";
import * as schema from "@morpics/db/schema";
import { drizzle as pgliteDrizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { usageHelpers } from "./usage";

const SCHEMA_SQL = `
CREATE TABLE "user" ("id" text PRIMARY KEY);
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

describe("usageHelpers.getUsage cold path", () => {
  let client: PGlite;
  let db: ReturnType<typeof pgliteDrizzle<typeof schema>>;
  let queries: string[];

  beforeEach(async () => {
    client = new PGlite();
    queries = [];
    await client.exec(SCHEMA_SQL);
    await client.exec(`INSERT INTO "user" (id) VALUES ('u1');`);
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

  it("returns an existing row in one query", async () => {
    await client.exec(`
      INSERT INTO "usage" (id, user_id, storage, cycle_end)
      VALUES ('usage-1', 'u1', 42, now() + interval '1 month');
    `);
    queries = [];
    const usage = await usageHelpers.getUsage(
      "u1",
      db as unknown as typeof appDb,
    );
    expect(queries).toHaveLength(1);
    expect(usage?.id).toBe("usage-1");
    expect(usage?.storage).toBe(42);
  });

  it("creates a missing row and returns it in two queries", async () => {
    queries = [];
    const usage = await usageHelpers.getUsage(
      "u1",
      db as unknown as typeof appDb,
    );
    expect(queries).toHaveLength(2);
    expect(queries[0]).toContain("select");
    expect(queries[1]).toContain('insert into "usage"');
    expect(usage?.userId).toBe("u1");
    expect(usage?.id).toBeTruthy();
    expect(usage?.transformations).toBe(0);
    expect(usage?.seats).toEqual([]);
    expect(usage?.cycleEnd).toBeInstanceOf(Date);
  });

  it("uses the hot path on a second call", async () => {
    await usageHelpers.getUsage("u1", db as unknown as typeof appDb);
    queries = [];
    const usage = await usageHelpers.getUsage(
      "u1",
      db as unknown as typeof appDb,
    );
    expect(queries).toHaveLength(1);
    expect(usage?.userId).toBe("u1");
  });
});
