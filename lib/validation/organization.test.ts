import { describe, expect, it } from "vitest";
import { organizationInputSchema, userProfileInputSchema } from "./organization";

describe("Phase 1 input validation", () => {
  it("accepts an organization with a timezone", () => {
    expect(organizationInputSchema.safeParse({ name: "Northstar HVAC", timezone: "America/New_York" }).success).toBe(true);
  });

  it("rejects empty organization names", () => {
    expect(organizationInputSchema.safeParse({ name: " ", timezone: "America/New_York" }).success).toBe(false);
  });

  it("only accepts known roles and UUID organization IDs", () => {
    expect(userProfileInputSchema.safeParse({ email: "dispatcher@example.com", fullName: "Dana Lee", role: "DISPATCHER", organizationId: "550e8400-e29b-41d4-a716-446655440000" }).success).toBe(true);
    expect(userProfileInputSchema.safeParse({ email: "not-an-email", fullName: "Dana Lee", role: "ADMIN", organizationId: "org-1" }).success).toBe(false);
  });
});
