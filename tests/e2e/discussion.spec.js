import { expect, test } from "@playwright/test";

test("user can create an auditable decision room", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "AI Council" })).toBeVisible();
  await expect(page.getByRole("button", { name: "auditable" })).toHaveClass(/bg-ink/);
  await expect(page.getByText("Mesh hits: 10")).toBeVisible();
  await expect(page.getByPlaceholder("Ask the council...")).toHaveAttribute("maxlength", "2000");

  await page.getByPlaceholder("Ask the council...").fill(
    "Which MVP direction should our hackathon team choose for the auditable AI room?",
  );
  await page.getByRole("button", { name: "Send" }).click();

  await expect(page.getByText("Round 0 · Independent")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Auditable summary")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Audit trail is the product edge")).toBeVisible();
});

test("user can create a regular free debate", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "regular" }).click();
  await page.getByPlaceholder("Ask the council...").fill("Hi");
  await page.getByPlaceholder("Ask the council...").press("Enter");

  await expect(page.getByText("Round 1 · Debate")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Final summary")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("The debate converged on a narrow, polished workflow", { exact: false })).toBeVisible();
  await expect(page.getByText("Details")).toHaveCount(0);
});

test("regular and auditable tabs retain separate discussion sessions", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("combobox", { name: "Rounds" }).selectOption("1");
  await page.getByPlaceholder("Ask the council...").fill(
    "Which MVP direction should our hackathon team choose for the auditable session?",
  );
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Auditable summary")).toBeVisible({ timeout: 20_000 });

  await page.getByRole("button", { name: "regular" }).click();
  await expect(page.getByText("AI Council · Regular")).toBeVisible();
  await expect(page.getByText("Auditable summary")).toHaveCount(0);

  await page.getByRole("combobox", { name: "Rounds" }).selectOption("1");
  await page.getByPlaceholder("Ask the council...").fill(
    "Which MVP direction should our hackathon team choose for the regular session?",
  );
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Final summary")).toBeVisible({ timeout: 20_000 });

  await page.getByRole("button", { name: "auditable" }).click();
  await expect(page.getByText("Auditable summary")).toBeVisible();
  await expect(page.getByText("Final summary")).toHaveCount(0);
});
