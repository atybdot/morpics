import { db as appDb } from "@morpics/db";
import { drizzle } from "@morpics/db/drizzle";
import { organization, usage, user as userSchema } from "@morpics/db/schema";
import type { UserTier } from "@morpics/db/schema/constants";

type AppDb = typeof appDb;

/**
 * Loads the fresh tier, usage and active organization for the session that
 * was actually presented on this request. The presented session row (which
 * may come from better-auth's cookie cache) is never replaced by another
 * device's newer session.
 */
export async function loadCustomSessionExtras<
  TUser extends { id: string },
  TSession extends object,
>({
  user,
  session,
  database = appDb,
}: {
  user: TUser;
  session: TSession;
  database?: AppDb;
}) {
  const activeOrganizationId =
    (session as { activeOrganizationId?: string | null })
      .activeOrganizationId ?? "";
  const [activeTierRows, usageRows, activeOrgRows] = await database.batch([
    database
      .select({ activeTier: userSchema.activeTier })
      .from(userSchema)
      .where(drizzle.eq(userSchema.id, user.id))
      .limit(1),
    database
      .select()
      .from(usage)
      .where(drizzle.eq(usage.userId, user.id))
      .limit(1),
    database
      .select()
      .from(organization)
      .where(drizzle.eq(organization.id, activeOrganizationId))
      .limit(1),
  ]);
  const [activeTier] = activeTierRows;
  const [usageRow] = usageRows;
  const [activeOrg] = activeOrgRows;

  return {
    user: { ...user, ...activeTier } as TUser & { activeTier?: UserTier },
    session: session as TSession & { activeOrganizationId: string | null },
    usage: usageRow,
    activeOrg,
  };
}
