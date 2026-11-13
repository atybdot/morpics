import { USAGE_METRIC_KEYS } from "@morpics/db/schema/subscription";
import z from "zod";

export const updateUsageSchema = z.object({
  usage: z
    .object({
      id: z.enum(USAGE_METRIC_KEYS),
      method: z.enum(["inc", "dec"]),
      value: z.number().min(1),
      orgId: z.string().optional(), // Required for seats operations
    })
    .array(),
});
