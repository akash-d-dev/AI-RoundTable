import { expect, test } from "@playwright/test";

const TOKEN = "a".repeat(43);

test("anonymous visitor can read a shared chat without private controls", async ({ page }) => {
  const consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  await page.route(`**/api/shared-conversations/${TOKEN}`, (route) => route.fulfill({
    json: {
      sharedAt: "2026-07-11T10:10:00.000Z",
      snapshot: sharedSnapshot(),
    },
  }));

  const response = await page.goto(`/share/${TOKEN}`);

  expect(response.headers()["cache-control"]).toBe("private, no-store");
  expect(response.headers()["referrer-policy"]).toBe("no-referrer");
  expect(response.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  await expect(page.getByText("Shared chat", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Architecture review" })).toBeVisible();
  await expect(page.getByText("How should sharing work?", { exact: true })).toBeVisible();
  await expect(page.getByText("Use a frozen capability link.", { exact: true })).toBeVisible();
  await expect(page.getByPlaceholder("Ask the council...")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Chat actions/ })).toHaveCount(0);
  expect(consoleErrors).toEqual([]);
});

test("revoked shared link renders an unavailable state", async ({ page }) => {
  await page.route(`**/api/shared-conversations/${TOKEN}`, (route) => route.fulfill({
    status: 404,
    json: { error: "Shared chat not found" },
  }));

  await page.goto(`/share/${TOKEN}`);

  await expect(page.getByRole("heading", { name: "Shared chat unavailable" })).toBeVisible();
  await expect(page.getByText("This link may have been stopped or replaced by its owner.")).toBeVisible();
});

test("owner creates and revokes a shared link from chat actions", async ({ page }) => {
  await mockOwnerPage(page);
  let active = false;
  await page.route("**/api/conversations/chat-1/share", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { share: active ? activeShare() : { active: false } } });
      return;
    }
    if (route.request().method() === "POST") {
      active = true;
      await route.fulfill({ status: 201, json: { share: activeShare() } });
      return;
    }
    if (route.request().method() === "DELETE") {
      active = false;
      await route.fulfill({ json: { ok: true } });
      return;
    }
    await route.fulfill({ status: 405, json: { error: "Unexpected method" } });
  });

  await page.goto("/regular");
  await page.getByRole("button", { name: "Chat actions for Architecture review" }).click();
  await page.getByRole("menuitem", { name: "Share" }).click();
  await expect(page.getByRole("heading", { name: "Share chat" })).toBeVisible();
  await page.getByRole("button", { name: "Create public link" }).click();
  await expect(page.getByLabel("Shared chat link")).toHaveValue(`http://127.0.0.1:4183/share/${TOKEN}`);
  await page.getByRole("button", { name: "Stop sharing" }).click();
  await expect(page.getByRole("button", { name: "Create public link" })).toBeVisible();
});

function activeShare() {
  return {
    active: true,
    url: `/share/${TOKEN}`,
    createdAt: "2026-07-11T10:00:00.000Z",
    updatedAt: "2026-07-11T10:10:00.000Z",
  };
}

function sharedSnapshot() {
  return {
    conversation: {
      mode: "regular",
      title: "Architecture review",
      createdAt: "2026-07-11T10:00:00.000Z",
      updatedAt: "2026-07-11T10:10:00.000Z",
    },
    exchanges: [{
      discussion: {
        id: "discussion-1",
        question: "How should sharing work?",
        mode: "regular",
        status: "completed",
        completionReason: "round_limit_reached",
        endedAtRound: 1,
        createdAt: "2026-07-11T10:01:00.000Z",
      },
      turns: [{
        id: "turn-1",
        model: "openai/gpt-4.1-mini",
        alias: "GPT 4.1 Mini",
        round: 0,
        phase: "independent",
        status: "completed",
        content: "Use a frozen capability link.",
        payload: { text: "Use a frozen capability link." },
        createdAt: "2026-07-11T10:02:00.000Z",
      }],
      brief: {
        status: "completed",
        payload: { outcome: "Use frozen snapshots." },
        createdAt: "2026-07-11T10:03:00.000Z",
      },
    }],
  };
}

async function mockOwnerPage(page) {
  await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: { id: "owner-1", email: "owner@example.test" } } }));
  await page.route("**/api/access", (route) => route.fulfill({
    json: { authenticated: true, allowedModes: ["regular", "auditable"], tools: { internet: true }, quota: null },
  }));
  await page.route("**/api/models", (route) => route.fulfill({
    json: {
      models: [
        { id: "openai/gpt-4.1-mini", label: "GPT 4.1 Mini", provider: "OpenAI" },
        { id: "xai/grok-4.1-fast-non-reasoning", label: "Grok 4.1 Fast Non-Reasoning", provider: "xAI" },
      ],
      summarizer: { id: "anthropic/claude-haiku-4.5", label: "Claude Haiku 4.5", provider: "Anthropic" },
    },
  }));
  await page.route("**/api/user/context", (route) => route.fulfill({ json: { regular: "", auditable: "" } }));
  await page.route(/\/api\/conversations\?.*/, (route) => route.fulfill({
    json: {
      items: [{
        id: "chat-1",
        mode: "regular",
        title: "Architecture review",
        updatedAt: "2026-07-11T10:10:00.000Z",
        exchangeCount: 1,
        latestStatus: "completed",
      }],
      nextCursor: null,
    },
  }));
}
