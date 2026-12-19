import { z } from "zod";

export const organizationInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  timezone: z.string().trim().min(1).max(80),
});

export const userProfileInputSchema = z.object({
  email: z.email(),
  fullName: z.string().trim().min(1).max(160),
  role: z.enum(["OWNER", "DISPATCHER", "TECHNICIAN"]),
  organizationId: z.uuid(),
});

export type OrganizationInput = z.infer<typeof organizationInputSchema>;
export type UserProfileInput = z.infer<typeof userProfileInputSchema>;
