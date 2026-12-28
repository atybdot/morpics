import { PGlite } from "@electric-sql/pglite";
import type { db as appDb } from "@morpics/db";
import * as schema from "@morpics/db/schema";
import { drizzle as pgliteDrizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getOrgOwner } from "./index";

const SCHEMA_SQL = `
CREATE TYPE "tier_enum" AS ENUM ('free', 'starter', 'pro');
CREATE TABLE "user" (
  "id" text PRIMARY KEY,
  "name" text NOT NULL,
  "email" text NOT NULL UNIQUE,
  "email_verified" boolean DEFAULT false NOT NULL,
  "image" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  "active_tier" "tier_enum" DEFAULT 'free' NOT NULL,
  "last_login_method" text,
  "dodo_customer_id" text
);
CREATE TABLE "member" (
  "id" text PRIMARY KEY,
  "organization_id" text NOT NULL,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE cascade,
  "role" text DEFAULT 'member' NOT NULL,
  "created_at" timestamp NOT NULL
);
`;

describe("getOrgOwner", () => {
  let client: PGlite;
  let db: ReturnType<typeof pgliteDrizzle<typeof schema>>;
  let queries: string[];

  beforeEach(async () => {
    client = new PGlite();
    queries = [];
    await client.exec(SCHEMA_SQL);
    await client.exec(`
      INSERT INTO "user" (id, name, email, active_tier) VALUES
        ('owner-1', 'Owner', 'owner@test.local', 'pro'),
        ('member-1', 'Member', 'member@test.local', 'free'),
        ('solo-1', 'Solo', 'solo@test.local', 'starter');
      INSERT INTO "member" (id, organization_id, user_id, role, created_at) VALUES
        ('m-owner', 'org-1', 'owner-1', 'owner', now()),
        ('m-member', 'org-1', 'member-1', 'member', now()),
        ('m-ownerless', 'org-ownerless', 'member-1', 'member', now());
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

  it("finds the owner in one query when the org has an owner", async () => {
    queries = [];
    const owner = await getOrgOwner(
      "org-1",
      undefined,
      db as unknown as typeof appDb,
    );
    expect(queries).toHaveLength(1);
    expect(owner.user.id).toBe("owner-1");
    expect(owner.user.activeTier).toBe("pro");
  });

  it("returns the fallback user only when the org has zero members", async () => {
    queries = [];
    const owner = await getOrgOwner(
      "org-empty",
      "solo-1",
      db as unknown as typeof appDb,
    );
    expect(queries).toHaveLength(3);
    expect(owner.user?.id).toBe("solo-1");
    expect(owner.user?.activeTier).toBe("starter");
  });

  it("still throws for an org with members but no owner", async () => {
    queries = [];
    await expect(
      getOrgOwner("org-ownerless", undefined, db as unknown as typeof appDb),
    ).rejects.toThrow("Unable to get owner details");
    expect(queries).toHaveLength(2);
  });

  it("returns undefined user for a zero-member org with no fallback userId", async () => {
    const owner = await getOrgOwner(
      "org-empty",
      undefined,
      db as unknown as typeof appDb,
    );
    expect(owner.user).toBeUndefined();
  });
});
