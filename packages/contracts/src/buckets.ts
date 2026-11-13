import z from "zod";

export const bucketStatsSchema = z.object({
  bucket: z.string(),
  bucketId: z.string(),
});
