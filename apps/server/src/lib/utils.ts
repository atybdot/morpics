import { db } from "@morpics/db";
import { drizzle } from "@morpics/db/drizzle";
import * as tables from "@morpics/db/schema";

export async function getOwner(
  {
    bucketSlug,
    key,
  }: {
    bucketSlug: string;
    key: string;
  },
  database: typeof db = db,
) {
  const rows = await database
    .select({
      owner: { userId: tables.member.userId },
      user: { activeTier: tables.user.activeTier },
      img: { id: tables.image.id },
      usage: tables.usage,
    })
    .from(tables.organization)
    .innerJoin(
      tables.member,
      drizzle.and(
        drizzle.eq(tables.member.organizationId, tables.organization.id),
        drizzle.eq(tables.member.role, "owner"),
      ),
    )
    .innerJoin(tables.user, drizzle.eq(tables.user.id, tables.member.userId))
    .innerJoin(
      tables.image,
      drizzle.and(
        drizzle.eq(tables.image.bucket_slug, tables.organization.slug),
        drizzle.eq(tables.image.key, `${bucketSlug}/${key}`),
      ),
    )
    .leftJoin(
      tables.usage,
      drizzle.eq(tables.usage.userId, tables.member.userId),
    )
    .where(drizzle.eq(tables.organization.slug, bucketSlug))
    .limit(1);

  if (rows.length === 0) {
    return null;
  }

  return rows[0];
}
