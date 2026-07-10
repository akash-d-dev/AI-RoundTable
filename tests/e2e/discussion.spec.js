import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }, testInfo) => {
  const hash = [...testInfo.title].reduce((value, character) => (value * 31 + character.charCodeAt(0)) % 200, 0);
  await page.setExtraHTTPHeaders({ "X-Real-IP": `198.51.100.${hash + 20}` });
});

test("guest auditable requests require login", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "AI Council" })).toBeVisible();
  await expect(page.getByRole("button", { name: "auditable" })).toHaveClass(/bg-ink/);
  await expect(page.getByText("Mesh hits: 10")).toBeVisible();
  await expect(page.getByPlaceholder("Ask the council...")).toHaveAttribute("maxlength", "2000");

  await page.getByPlaceholder("Ask the council...").fill(
    "Which MVP direction should our hackathon team choose for the auditable AI room?",
  );
  await page.getByRole("button", { name: "Send" }).click();

  await expect(page.getByText("Login required.")).toBeVisible();
  await expect(page.getByText("Round 0 · Independent")).toHaveCount(0);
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
  await page.getByRole("button", { name: "regular" }).click();
  await page.getByRole("combobox", { name: "Rounds" }).selectOption("1");
  await page.getByPlaceholder("Ask the council...").fill(
    "Which MVP direction should our hackathon team choose for the regular session?",
  );
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Final summary")).toBeVisible({ timeout: 20_000 });

  await page.getByRole("button", { name: "auditable" }).click();
  await page.getByPlaceholder("Ask the council...").fill(
    "Which MVP direction should our hackathon team choose for the auditable session?",
  );
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Login required.")).toBeVisible();
  await expect(page.getByText("Final summary")).toHaveCount(0);

  await page.getByRole("button", { name: "regular" }).click();
  await expect(page.getByText("Final summary")).toBeVisible();
});

test("a follow-up keeps the conversation in the active page without persistence", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "regular" }).click();
  await page.getByRole("combobox", { name: "Rounds" }).selectOption("1");
  await page.getByRole("button", { name: "GPT Mini" }).click();
  await page.getByPlaceholder("Ask the council...").fill("What is the strongest MVP direction?");
  await page.getByPlaceholder("Ask the council...").press("Enter");
  await expect(page.getByText("Final summary")).toBeVisible({ timeout: 20_000 });

  await page.getByRole("button", { name: "Mistral Large 3" }).click();
  await page.getByRole("button", { name: "Gemini" }).click();
  await page.getByPlaceholder("Ask the council...").fill("How should we refine that direction?");
  await page.getByPlaceholder("Ask the council...").press("Enter");

  await expect(page.getByText("Final summary")).toHaveCount(2, { timeout: 20_000 });
  await expect(page.getByText("What is the strongest MVP direction?")).toBeVisible();
  await expect(page.getByText("Mistral Large 3").first()).toBeVisible();

  await page.reload();
  await expect(page.getByText("AI Council · Auditable")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("What is the strongest MVP direction?")).toHaveCount(0);
  await expect(page.getByText("Final summary")).toHaveCount(0);
  await expect(
    page.evaluate(() => [localStorage.getItem("ai-council:conversation-ids:v1"), localStorage.getItem("ai-council:thread-collapse:v1")]),
  ).resolves.toEqual([null, null]);
});

test("round collapsing remains mode-specific for the active page", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "regular" }).click();
  await page.getByRole("combobox", { name: "Rounds" }).selectOption("1");
  await page.getByPlaceholder("Ask the council...").fill("Show me an auditable collapse test.");
  await page.getByRole("button", { name: "Send" }).click();

  await expect(page.getByText("Final summary")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Collapse Round 0 · Independent" })).toBeVisible();

  await page.getByRole("button", { name: "Collapse all rounds" }).click();
  await expect(page.getByText("Show me an auditable collapse test.")).toBeVisible();
  await expect(page.getByText("Final summary")).toBeVisible();
  await expect(page.getByText("Round 0 · Independent")).toHaveCount(0);

  await page.getByRole("button", { name: "auditable" }).click();
  await expect(page.getByRole("button", { name: "Collapse all rounds" })).toBeVisible();
  await expect(page.getByText("Round 0 · Independent")).toHaveCount(0);

  await page.getByRole("button", { name: "regular" }).click();
  await expect(page.getByRole("button", { name: "Expand all rounds" })).toBeVisible();
  await page.getByRole("button", { name: "Expand all rounds" }).click();
  const roundZero = page.getByRole("button", { name: "Collapse Round 0 · Independent" });
  await expect(roundZero).toHaveAttribute("aria-expanded", "true");

  await roundZero.click();
  await expect(page.getByRole("button", { name: "Expand Round 0 · Independent" })).toHaveAttribute("aria-expanded", "false");
});

test("tool access is mode-specific and resets after reload", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: "Open tools" }).click();
  await expect(page.getByRole("dialog", { name: "Tools" })).toBeVisible();
  const internetToggle = page.getByRole("switch", { name: "Internet access" });
  await expect(internetToggle).toHaveAttribute("aria-checked", "false");
  await internetToggle.click();
  await expect(internetToggle).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Close tools" }).click();
  await expect(page.getByRole("dialog", { name: "Tools" })).toHaveCount(0);

  await page.getByRole("button", { name: "regular" }).click();
  await page.getByRole("button", { name: "Open tools" }).click();
  await expect(page.getByRole("switch", { name: "Internet access" })).toHaveAttribute("aria-checked", "false");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Tools" })).toHaveCount(0);

  await page.getByRole("button", { name: "auditable" }).click();
  await page.getByRole("button", { name: "Open tools" }).click();
  await expect(page.getByRole("switch", { name: "Internet access" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Close tools" }).click();
  await page.getByPlaceholder("Ask the council...").fill("What current evidence should our team consider?");
  await page.getByPlaceholder("Ask the council...").press("Enter");
  await expect(page.getByText("Login required.")).toBeVisible();

  await page.reload();
  await page.getByRole("button", { name: "Open tools" }).click();
  await expect(page.getByRole("switch", { name: "Internet access" })).toHaveAttribute("aria-checked", "false");
});
