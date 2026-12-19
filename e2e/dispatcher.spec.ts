import { expect, test } from "playwright/test";

test("dispatcher previews dependency violations before applying a reschedule", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Schedule board" })).toBeVisible();

  const task = page.locator("[draggable='true']").filter({ hasText: "Inspect existing furnace" });
  const tuesdayCell = page.getByTestId("calendar-cell-tech-avery-2026-12-08");
  await task.dragTo(tuesdayCell, { targetPosition: { x: 90, y: 70 } });

  await expect(page.getByRole("dialog")).toContainText("Dependency violations detected");
  await expect(page.getByRole("dialog")).toContainText("Stage replacement unit");
  await page.getByRole("button", { name: "Save reschedule" }).click();
  await expect(page.getByRole("status")).toContainText("moved to");

  await page.getByRole("link", { name: "Open job" }).first().click();
  await expect(page.getByRole("heading", { name: "Task dependency graph" })).toBeVisible();
  await expect(page.getByText("Starts after").first()).toBeVisible();

  await page.getByRole("link", { name: "Schedule board" }).click();
  await page.getByRole("button", { name: "Review re-plan" }).click();
  await expect(page.getByRole("dialog")).toContainText("Approval required");
  await expect(page.getByRole("dialog")).toContainText("Install and commission");
  await page.getByRole("button", { name: "Approve and apply" }).click();
  await expect(page.getByRole("heading", { name: "Recent audit activity" })).toBeVisible();
  await expect(page.getByRole("status")).toContainText("Mocked");

  await page.getByRole("link", { name: "Reports" }).click();
  await expect(page.getByRole("heading", { name: "Operations report" })).toBeVisible();
  await expect(page.getByText("Average delay by cause")).toBeVisible();
});
