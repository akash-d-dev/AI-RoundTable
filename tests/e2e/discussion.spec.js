import { expect, test } from "@playwright/test";

const RUN_OCTET = Math.floor(Date.now() / 1000) % 200 + 20;

test.beforeEach(async ({ page }, testInfo) => {
  const hash = [...testInfo.title].reduce((value, character) => (value * 31 + character.charCodeAt(0)) % 200, 0);
  await page.setExtraHTTPHeaders({ "X-Real-IP": `198.51.${RUN_OCTET}.${hash + 20}` });
});

test("guest starts in Regular with Auditable and Internet locked", async ({ page }) => {
  await stubLoginPopup(page);
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "AI Council" })).toBeVisible();
  await expect(page.getByRole("button", { name: "regular", exact: true })).toHaveClass(/bg-ink/);
  await expect(page.getByText("Mesh hits: 10")).toBeVisible();
  await expect(page.getByText("10/10 free hits left")).toBeVisible();
  await expect(page.getByPlaceholder("Ask the council...")).toHaveAttribute("maxlength", "2000");

  await page.getByRole("button", { name: "auditable", exact: true }).click();
  await expect(page.getByRole("button", { name: "regular", exact: true })).toHaveClass(/bg-ink/);

  await page.getByRole("button", { name: "Open tools" }).click();
  await expect(page.getByRole("switch", { name: "Internet access" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Log in to enable" })).toBeVisible();
});

test("Compare diagnostic startup is clearly labeled and disables Internet tools", async ({ page }) => {
  await page.route("**/api/models", (route) => route.fulfill({
    json: {
      executionMode: "compare-demo",
      models: [
        { id: "openai/gpt-4o-mini", label: "GPT 4o Mini", provider: "OpenAI" },
        { id: "google/gemini-2.5-flash", label: "Gemini 2.5 Flash", provider: "Google" },
        { id: "amazon/nova-micro-v1", label: "Nova Micro", provider: "Amazon" },
      ],
    },
  }));
  await page.goto("/");

  await expect(page.getByText("Compare demo · billable")).toBeVisible();
  await page.getByRole("button", { name: "Open tools" }).click();
  await expect(page.getByText("Unavailable while Compare diagnostic mode is active.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Log in to enable" })).toHaveCount(0);
});

test("guest can create a regular free debate with the atomic first-send flow", async ({ page }) => {
  const startRequests = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/api/conversations/start")) {
      startRequests.push(request.postDataJSON());
    }
  });
  await page.goto("/");
  await page.getByPlaceholder("Ask the council...").fill("Hi");
  await page.getByPlaceholder("Ask the council...").press("Enter");

  await expect(page.getByText("Round 1 · Debate")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Final summary")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("The debate converged on a narrow, polished workflow", { exact: false })).toBeVisible();
  expect(startRequests).toHaveLength(1);
  expect(startRequests[0]).toMatchObject({ mode: "regular", question: "Hi", tools: { internet: false } });
  await expect(page.getByText("0/10 free hits left")).toBeVisible();
});

test("a guest follow-up stays in memory and refresh clears it", async ({ page }) => {
  await page.goto("/");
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

  await page.reload();
  await expect(page.getByText("AI Council · Regular")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("What is the strongest MVP direction?")).toHaveCount(0);
  await expect(page.getByText("Final summary", { exact: true })).toHaveCount(0);
  await expect(page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length }))).resolves.toEqual({ local: 0, session: 0 });
});

test("round collapsing remains in memory for the Regular workspace", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("combobox", { name: "Rounds" }).selectOption("1");
  await page.getByPlaceholder("Ask the council...").fill("Show me a collapse test.");
  await page.getByRole("button", { name: "Send" }).click();

  await expect(page.getByText("Final summary")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Collapse all rounds" }).click();
  await expect(page.getByText("Show me a collapse test.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Expand Round 0 · Independent" })).toBeVisible();
  await page.getByRole("button", { name: "Expand all rounds" }).click();
  await expect(page.getByRole("button", { name: "Collapse Round 0 · Independent" })).toBeVisible();
});

test("signed-in users get mode-filtered history and client-only New Chat", async ({ page }) => {
  const starts = [];
  await mockSignedInApis(page, starts);
  await page.goto("/");

  await expect(page.getByRole("button", { name: "New chat" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Regular saved chat/ })).toBeVisible();
  await expect(page.getByText("AI Council · Regular")).toBeVisible();

  await page.getByRole("button", { name: /^Regular saved chat/ }).click();
  await expect(page.getByText("Saved regular question")).toBeVisible();

  await page.getByRole("button", { name: "auditable", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Auditable saved chat/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Regular saved chat/ })).toHaveCount(0);

  await page.getByRole("button", { name: "New chat" }).click();
  await expect(page.getByText("AI Council · Auditable")).toBeVisible();
  await page.getByPlaceholder("Ask the council...").fill("Create a new saved audit chat");
  await page.getByPlaceholder("Ask the council...").press("Enter");

  await expect.poll(() => starts.length).toBe(1);
  expect(starts[0]).toMatchObject({ mode: "auditable", question: "Create a new saved audit chat" });
});

test("signed-in Internet access is mode-specific and resets after reload", async ({ page }) => {
  await mockSignedInApis(page, []);
  await page.goto("/");

  await page.getByRole("button", { name: "Open tools" }).click();
  const internetToggle = page.getByRole("switch", { name: "Internet access" });
  await expect(internetToggle).toBeEnabled();
  await internetToggle.click();
  await expect(internetToggle).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Close tools" }).click();

  await page.getByRole("button", { name: "auditable", exact: true }).click();
  await page.getByRole("button", { name: "Open tools" }).click();
  await expect(page.getByRole("switch", { name: "Internet access" })).toHaveAttribute("aria-checked", "false");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "regular", exact: true }).click();
  await page.getByRole("button", { name: "Open tools" }).click();
  await expect(page.getByRole("switch", { name: "Internet access" })).toHaveAttribute("aria-checked", "true");

  await page.reload();
  await page.getByRole("button", { name: "Open tools" }).click();
  await expect(page.getByRole("switch", { name: "Internet access" })).toHaveAttribute("aria-checked", "false");
});

test("signed-in mobile history opens as a drawer and deletes with confirmation", async ({ page }) => {
  const deletes = [];
  await page.setViewportSize({ width: 390, height: 844 });
  await mockSignedInApis(page, [], deletes);
  await page.goto("/");

  await page.getByRole("button", { name: "Open chat history" }).click();
  await expect(page.getByRole("dialog", { name: "Chat history" })).toBeVisible();
  await page.getByRole("button", { name: "Delete Regular saved chat" }).click();
  const confirmation = page.getByRole("alertdialog", { name: "Delete chat?" });
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole("button", { name: "Delete", exact: true }).click();

  await expect.poll(() => deletes).toEqual(["regular-1"]);
  await expect(page.getByRole("button", { name: /^Regular saved chat/ })).toHaveCount(0);
  await expect(confirmation).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Chat history" })).toHaveCount(0);
});

async function stubLoginPopup(page) {
  await page.addInitScript(() => {
    window.open = () => ({ closed: false });
  });
}

async function mockSignedInApis(page, starts, deletes = []) {
  const user = { id: "user-1", email: "user@example.com", displayName: "Demo User" };
  const histories = {
    regular: [{ id: "regular-1", mode: "regular", title: "Regular saved chat", updatedAt: "2026-07-10T10:00:00.000Z", exchangeCount: 1, latestStatus: "completed" }],
    auditable: [{ id: "auditable-1", mode: "auditable", title: "Auditable saved chat", updatedAt: "2026-07-10T11:00:00.000Z", exchangeCount: 1, latestStatus: "completed" }],
  };

  await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user } }));
  await page.route("**/api/access", (route) => route.fulfill({
    json: { authenticated: true, allowedModes: ["regular", "auditable"], tools: { internet: true }, quota: null },
  }));
  await page.route(/\/api\/conversations\?.*/, (route) => {
    const mode = new URL(route.request().url()).searchParams.get("mode") ?? "regular";
    return route.fulfill({ json: { items: histories[mode], nextCursor: null } });
  });
  await page.route(/\/api\/conversations\/(regular-1|auditable-1)$/, (route) => {
    const id = route.request().url().split("/").at(-1);
    const mode = id.startsWith("regular") ? "regular" : "auditable";
    if (route.request().method() === "DELETE") {
      deletes.push(id);
      histories[mode] = histories[mode].filter((item) => item.id !== id);
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ json: snapshot({ id, mode, question: `Saved ${mode} question`, status: "completed" }) });
  });
  await page.route("**/api/conversations/start", async (route) => {
    const payload = route.request().postDataJSON();
    starts.push(payload);
    return route.fulfill({
      status: 201,
      json: {
        discussion: { id: "discussion-new" },
        conversation: snapshot({ id: "conversation-new", mode: payload.mode, question: payload.question, status: "completed" }),
        quota: null,
      },
    });
  });
}

function snapshot({ id, mode, question, status }) {
  return {
    conversation: { id, mode, baseContext: "", memory: "" },
    exchanges: [{
      discussion: {
        id: `${id}-discussion`,
        question,
        status,
        rounds: 1,
        models: ["openai/gpt-4o-mini", "google/gemini-2.5-flash"],
        tools: { internet: false },
      },
      turns: [],
      brief: null,
    }],
  };
}
