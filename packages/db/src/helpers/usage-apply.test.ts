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

describe("usageHelpers.applyUpdates", () => {
  let client: PGlite;
  let db: ReturnType<typeof pgliteDrizzle<typeof schema>>;
  let queries: string[];

  beforeEach(async () => {
    client = new PGlite();
    queries = [];
    await client.exec(SCHEMA_SQL);
    await client.exec(`
      INSERT INTO "user" (id) VALUES ('u1');
      INSERT INTO "usage" (id, user_id, storage, bandwidth, transformations, seats, cycle_end)
      VALUES
        ('usage-1', 'u1', 100, 50, 0,
         '[{"orgId":"org-a","members":3}]'::jsonb,
         now() + interval '1 month');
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

  it("collapses repeated numeric inc/dec into one UPDATE", async () => {
    queries = [];
    await usageHelpers.applyUpdates({
      userId: "u1",
      database: db as unknown as typeof appDb,
      items: [
        { id: "storage", method: "inc", value: 5 },
        { id: "storage", method: "inc", value: 7 },
        { id: "storage", method: "dec", value: 3 },
        { id: "bandwidth", method: "inc", value: 10 },
      ],
    });

    expect(queries).toHaveLength(1);
    expect(queries[0]).toContain('update "usage"');
    const [usage] = await db.query.usage.findMany();
    expect(usage?.storage).toBe(109);
    expect(usage?.bandwidth).toBe(60);
  });

  it("applies seats items in input order with one read and one update", async () => {
    queries = [];
    await usageHelpers.applyUpdates({
      userId: "u1",
      database: db as unknown as typeof appDb,
      items: [
        { id: "seats", method: "dec", value: 5, orgId: "org-a" },
        { id: "seats", method: "inc", value: 2, orgId: "org-a" },
        { id: "seats", method: "inc", value: 4, orgId: "org-b" },
        { id: "seats", method: "dec", value: 1, orgId: "org-b" },
      ],
    });

    expect(queries).toHaveLength(2);
    expect(queries[0]).toContain("select");
    expect(queries[1]).toContain('update "usage"');
    const [usage] = await db.query.usage.findMany();
    expect(usage?.seats).toEqual([
      { orgId: "org-a", members: 2 },
      { orgId: "org-b", members: 3 },
    ]);
  });

  it("combines numeric and seats updates into one UPDATE after one read", async () => {
    queries = [];
    await usageHelpers.applyUpdates({
      userId: "u1",
      database: db as unknown as typeof appDb,
      items: [
        { id: "storage", method: "inc", value: 9 },
        { id: "seats", method: "inc", value: 1, orgId: "org-a" },
      ],
    });

    expect(queries).toHaveLength(2);
    const [usage] = await db.query.usage.findMany();
    expect(usage?.storage).toBe(109);
    expect(usage?.seats).toEqual([{ orgId: "org-a", members: 4 }]);
  });

  it("validates seats orgId before any query and skips empty batches", async () => {
    queries = [];
    await expect(
      usageHelpers.applyUpdates({
        userId: "u1",
        database: db as unknown as typeof appDb,
        items: [
          { id: "storage", method: "inc", value: 5 },
          { id: "seats", method: "inc", value: 1 },
        ],
      }),
    ).rejects.toThrow("orgId required for seats operations");
    expect(queries).toHaveLength(0);

    await expect(
      usageHelpers.applyUpdates({
        userId: "u1",
        database: db as unknown as typeof appDb,
        items: [],
      }),
    ).resolves.toEqual([]);
    expect(queries).toHaveLength(0);
  });

  it("creates the usage row for a cold seats update", async () => {
    await client.exec(
      `INSERT INTO "user" (id) VALUES ('u2'); DELETE FROM "usage" WHERE user_id = 'u1';`,
    );
    queries = [];
    await usageHelpers.applyUpdates({
      userId: "u1",
      database: db as unknown as typeof appDb,
      items: [{ id: "seats", method: "inc", value: 2, orgId: "org-a" }],
    });

    expect(queries).toHaveLength(4);
    const [usage] = await db.query.usage.findMany();
    expect(usage?.seats).toEqual([{ orgId: "org-a", members: 2 }]);
  });
});
