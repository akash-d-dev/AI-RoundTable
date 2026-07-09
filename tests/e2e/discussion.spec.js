import { expect, test } from "@playwright/test";

test("user can create an auditable decision room", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Multi-model debate without fake consensus." })).toBeVisible();
  await page.getByRole("button", { name: "Start auditable discussion" }).click();

  await expect(page.getByRole("heading", { name: /Models are debating|Brief ready|Queued for Mesh/ })).toBeVisible();
  await expect(page.getByText("Auditable decision brief")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Audit trail is the product edge")).toBeVisible();
  await expect(page.getByText("Round zero: independent")).toBeVisible();
});
