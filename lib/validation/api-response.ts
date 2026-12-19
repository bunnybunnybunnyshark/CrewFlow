import { z } from "zod";

export const apiErrorSchema = z.object({ error: z.string() }).strict();
export const scheduleMutationResponseSchema = z.object({
  auditRows: z.number().int().nonnegative(),
  notifications: z.object({ emailsSent: z.number().int().nonnegative(), smsSent: z.number().int().nonnegative(), mock: z.boolean() }).nullable(),
  notificationError: z.string().optional(),
}).strict();
