import { updateUsageSchema } from "@morpics/contracts";
import { usageHelpers } from "@morpics/db/helpers/usage";
import { protectedProcedure } from "..";

export const usageRoutes = {
  update: protectedProcedure
    .route({
      method: "POST",
    })
    .input(updateUsageSchema)
    .handler(async ({ input, context }) => {
      await Promise.all(
        input.usage.map(async (item) => {
          if (item.method === "inc") {
            return usageHelpers.incrementMetric({
              userId: context.session.user.id,
              metric: item.id,
              value: item.value,
              orgId: item.orgId,
            });
          }
          return usageHelpers.decrementMetric({
            userId: context.session.user.id,
            metric: item.id,
            value: item.value,
            orgId: item.orgId,
          });
        }),
      );
    }),
  get: protectedProcedure
    .route({
      method: "GET",
    })
    .handler(async ({ context }) => {
      return (
        context.session.usage ??
        (await usageHelpers.getUsage(context.session.user.id))
      );
    }),
  check: protectedProcedure
    .route({ method: "GET" })
    .handler(async ({ context }) => {
      const userTier = context.session.user.activeTier ?? "free";

      return usageHelpers.checkAllMetricsWithUsage({
        usage: context.session.usage,
        userTier,
      });
    }),
};
