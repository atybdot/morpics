import { PGlite } from "@electric-sql/pglite";
import * as schema from "@morpics/db/schema";
import { drizzle as pgliteDrizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadCustomSessionExtras } from "./session";

type ExtrasDatabase = Parameters<typeof loadCustomSessionExtras>[0]["database"];

function asAppDb(db: unknown): ExtrasDatabase {
  return Object.assign(db as object, {
    batch: (queries: Promise<unknown>[]) => Promise.all(queries),
  }) as ExtrasDatabase;
}

const SCHEMA_SQL = `
CREATE TYPE "tier_enum" AS ENUM ('free', 'starter', 'pro');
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
CREATE TABLE "session" (
  "id" text PRIMARY KEY,
  "expires_at" timestamp NOT NULL,
  "token" text NOT NULL UNIQUE,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  "ip_address" text,
  "user_agent" text,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE cascade,
  "active_organization_id" text
);
`;

describe("customSession active organization", () => {
  let client: PGlite;
  let db: ReturnType<typeof pgliteDrizzle<typeof schema>>;

  beforeEach(async () => {
    client = new PGlite();
    await client.exec(SCHEMA_SQL);
    await client.exec(`
      INSERT INTO "user" (id, active_tier) VALUES ('u1', 'pro');
      INSERT INTO "organization" (id, name, slug, created_at) VALUES
        ('org-a', 'Alpha', 'alpha', now()),
        ('org-b', 'Beta', 'beta', now());
      INSERT INTO "usage" (id, user_id, transformations, cycle_end)
        VALUES ('usage-1', 'u1', 7, now() + interval '1 month');
      INSERT INTO "session"
        (id, expires_at, token, created_at, user_id, active_organization_id)
        VALUES
        ('s-old', now() + interval '1 day', 'token-old', now() - interval '1 hour', 'u1', 'org-a'),
        ('s-new', now() + interval '1 day', 'token-new', now(), 'u1', 'org-b');
    `);
    db = pgliteDrizzle(client, { schema });

    const sessions = await db.query.session.findMany({
      where: (f, o) => o.eq(f.userId, "u1"),
      orderBy: (f, o) => o.asc(f.createdAt),
    });
    expect(sessions.map((row) => row.id)).toEqual(["s-old", "s-new"]);
  });

  afterEach(async () => {
    await client.close();
  });

  it("uses the presented session, not another device's newer session", async () => {
    const sessions = await db.query.session.findMany({
      where: (f, o) => o.eq(f.userId, "u1"),
      orderBy: (f, o) => o.asc(f.createdAt),
    });
    const oldSession = sessions[0];
    const newSession = sessions[1];
    if (!oldSession || !newSession) throw new Error("missing sessions");

    const forOld = await loadCustomSessionExtras({
      user: { id: "u1" },
      session: oldSession,
      database: asAppDb(db),
    });
    expect(forOld.session.id).toBe("s-old");
    expect(forOld.session.activeOrganizationId).toBe("org-a");
    expect(forOld.activeOrg?.id).toBe("org-a");
    expect(forOld.user).toMatchObject({ id: "u1", activeTier: "pro" });
    expect(forOld.usage?.transformations).toBe(7);

    const forNew = await loadCustomSessionExtras({
      user: { id: "u1" },
      session: newSession,
      database: asAppDb(db),
    });
    expect(forNew.session.id).toBe("s-new");
    expect(forNew.session.activeOrganizationId).toBe("org-b");
    expect(forNew.activeOrg?.id).toBe("org-b");
  });

  it("preserves null and dangling active organization behavior", async () => {
    const base = {
      id: "s-null",
      expiresAt: new Date(Date.now() + 60_000),
      token: "t",
      createdAt: new Date(),
      updatedAt: new Date(),
      ipAddress: null,
      userAgent: null,
      userId: "u1",
    };
    const database = asAppDb(db);

    const noOrg = await loadCustomSessionExtras({
      user: { id: "u1" },
      session: { ...base, activeOrganizationId: null },
      database,
    });
    expect(noOrg.session.activeOrganizationId).toBeNull();
    expect(noOrg.activeOrg).toBeUndefined();

    const dangling = await loadCustomSessionExtras({
      user: { id: "u1" },
      session: { ...base, id: "s-dangling", activeOrganizationId: "missing" },
      database,
    });
    expect(dangling.session.activeOrganizationId).toBe("missing");
    expect(dangling.activeOrg).toBeUndefined();
  });
});
