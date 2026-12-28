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
      await usageHelpers.applyUpdates({
        userId: context.session.user.id,
        items: input.usage,
      });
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
