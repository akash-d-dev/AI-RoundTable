import { expect, test } from "@playwright/test";

test("user can create an auditable decision room", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "AI Council" })).toBeVisible();
  await expect(page.getByRole("button", { name: "auditable" })).toHaveClass(/bg-ink/);
  await expect(page.getByText("Mesh hits: 10")).toBeVisible();

  await page.getByPlaceholder("Ask the council...").fill(
    "Which MVP direction should our hackathon team choose for the auditable AI room?",
  );
  await page.getByRole("button", { name: "Send" }).click();

  await expect(page.getByText("Round 0 · Independent")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Auditable summary")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Audit trail is the product edge")).toBeVisible();
});
