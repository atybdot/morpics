import { bucketStatsSchema } from "@morpics/contracts";
import { db } from "@morpics/db";
import { drizzle } from "@morpics/db/drizzle";
import { protectedProcedure } from "..";

const queries = {
  stats: protectedProcedure
    .route({ path: "/bucket/stats" })
    .meta({ "description:": "Get an image for a specified bucket " })
    .input(bucketStatsSchema)
    .handler(async ({ input }) => {
      const [stats] = await db
        .select({
          members:
            drizzle.sql<number>`(select count(*)::int from member where organization_id = ${input.bucketId})`.as(
              "members",
            ),
          images:
            drizzle.sql<number>`(select count(*)::int from images where bucket_slug = ${input.bucket})`.as(
              "images",
            ),
          transformations:
            drizzle.sql<number>`(select count(distinct t.image_id)::int from transformation t inner join images i on t.image_id = i.id where i.bucket_slug = ${input.bucket})`.as(
              "transformations",
            ),
        })
        .from(drizzle.sql`(select 1) as one`);

      return {
        bucketId: input.bucketId,
        members: stats?.members ?? 0,
        images: stats?.images ?? 0,
        transformations: stats?.transformations ?? 0,
      };
    }),
};

export const bucketRoutes = { ...queries };
