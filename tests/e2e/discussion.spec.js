import { expect, test } from "@playwright/test";

const RUN_OCTET = process.pid % 200 + 20;

test.beforeEach(async ({ page }, testInfo) => {
  const hash = [...testInfo.title].reduce((value, character) => (value * 31 + character.charCodeAt(0)) % 200, 0);
  await page.setExtraHTTPHeaders({ "X-Real-IP": `198.51.${RUN_OCTET}.${hash + 20}` });
});

test("guest starts in Regular with Auditable and Internet locked", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "AI Council" })).toBeVisible();
  await page.getByRole("button", { name: "2 models · 2 rounds" }).click();
  await expect(page.getByRole("button", { name: "Remove GPT 4.1" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove Claude Haiku 4.5" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove Claude 3 Haiku" })).toHaveCount(0);
  await expect(page.getByText("Summarizer", { exact: true })).toBeVisible();
  await expect(page.getByTitle("Claude Haiku 4.5 · Anthropic · fixed final summarizer")).toBeVisible();
  await expect(page.getByRole("button", { name: "Gemini 2.5 Flash" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "regular", exact: true })).toHaveClass(/bg-strong/);
  await expect(page.getByText("Mesh hits: 7")).toBeVisible();
  await expect(page.getByText("50/50 free hits left")).toBeVisible();
  await expect(page.getByPlaceholder("Ask the council...")).toHaveAttribute("maxlength", "2000");

  await page.getByRole("button", { name: "Open tools" }).click();
  await expect(page.getByRole("switch", { name: "Internet access" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Log in to enable" })).toBeVisible();

  const authRequest = page.waitForRequest("**/api/auth/google");
  await page.getByRole("button", { name: "auditable", exact: true }).click();
  await authRequest;
});

test("Compare diagnostic keeps Internet tools available to signed-in users", async ({ page }) => {
  await mockSignedInApis(page, []);
  await page.route("**/api/models", (route) => route.fulfill({
    json: {
      executionMode: "compare-demo",
      models: [
        { id: "openai/gpt-5", label: "GPT 5", provider: "OpenAI" },
        { id: "x-ai/grok-4.3", label: "Grok 4.3", provider: "xAI" },
      ],
      summarizer: { id: "anthropic/claude-haiku-4.5", label: "Claude Haiku 4.5", provider: "Anthropic" },
    },
  }));
  await page.goto("/");

  await page.getByRole("button", { name: "Open tools" }).click();
  await expect(page.getByRole("switch", { name: "Internet access" })).toBeEnabled();
  await expect(page.getByRole("switch", { name: "Internet access" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("switch", { name: "Internet access" }).click();
  await expect(page.getByRole("switch", { name: "Internet access" })).toHaveAttribute("aria-checked", "false");
});

test("first visit defaults to light regardless of the system theme", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");

  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await expect(page.locator("main")).toHaveCSS("background-color", "rgb(249, 249, 249)");
});

test("guest can toggle and persist dark mode from the global menu", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");

  const trigger = page.getByRole("button", { name: "Open appearance menu" });
  await trigger.click();
  const themeToggle = page.getByRole("menuitemcheckbox", { name: "Dark mode" });
  await expect(themeToggle).toHaveAttribute("aria-checked", "false");
  await themeToggle.click();

  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(themeToggle).toHaveAttribute("aria-checked", "true");
  await expect(page.evaluate(() => localStorage.getItem("ai-council:theme:v1"))).resolves.toBe("dark");

  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);

  await trigger.click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu", { name: "Appearance menu" })).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await trigger.click();
  await page.getByRole("heading", { name: "Ask once. Watch models debate." }).click();
  await expect(page.getByRole("menu", { name: "Appearance menu" })).toHaveCount(0);
});

test("signed-in account menu shows avatar fallback, theme, and logout", async ({ page }) => {
  const logouts = [];
  await mockSignedInApis(page, [], [], logouts);
  await page.goto("/");

  const trigger = page.getByRole("button", { name: "Open account menu for Demo User" });
  await expect(trigger.getByText("DU")).toBeVisible();
  await trigger.click();
  await expect(page.getByRole("menuitemcheckbox", { name: "Dark mode" })).toBeVisible();
  await page.getByRole("menuitem", { name: "Log out" }).click();

  await expect.poll(() => logouts).toEqual(["logout"]);
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
});

test("context tracker shows usage and manually compacts a saved chat", async ({ page }) => {
  const compactions = [];
  await mockSignedInApis(page, [], [], [], compactions);
  await page.goto("/regular/regular-1");

  const tracker = page.getByRole("button", { name: "Context window 26% used" });
  await expect(tracker).toBeVisible();
  await tracker.click();
  await expect(page.getByText("26% used (74% left)")).toBeVisible();
  await expect(page.getByText("26k / 100k estimated tokens")).toBeVisible();
  await page.getByRole("button", { name: "Compact now" }).click();

  await expect.poll(() => compactions).toEqual(["regular-1"]);
  await expect(page.getByRole("button", { name: "Context window 10% used" })).toBeVisible();
});

test("redirect callback stores a JWT and authenticates the navbar", async ({ page }) => {
  const token = "e2e.jwt.token";
  const user = { id: "redirect-user", email: "redirect@example.com", displayName: "Redirect User", avatarUrl: null };
  const bearerRequests = [];

  await page.route("**/api/auth/me", (route) => {
    const signedIn = route.request().headers().authorization === `Bearer ${token}`;
    if (signedIn) bearerRequests.push("me");
    return route.fulfill({ json: { user: signedIn ? user : null } });
  });
  await page.route("**/api/access", (route) => {
    const signedIn = route.request().headers().authorization === `Bearer ${token}`;
    if (signedIn) bearerRequests.push("access");
    return route.fulfill({
      json: signedIn
        ? { authenticated: true, allowedModes: ["regular", "auditable"], tools: { internet: true }, quota: null }
        : {
            authenticated: false,
            allowedModes: ["regular"],
            tools: { internet: false },
            quota: { limit: 50, used: 0, remaining: 50 },
          },
    });
  });
  await page.route("**/api/user/context", (route) => route.fulfill({ json: { regular: "", auditable: "" } }));
  await page.route(/\/api\/conversations\?.*/, (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.route("**/api/auth/google", (route) => route.fulfill({
    status: 302,
    headers: { Location: `http://localhost:5173/auth/callback#access_token=${token}` },
  }));
  await page.goto("/");

  await page.getByRole("button", { name: "Log in" }).click();

  await expect(page.getByRole("button", { name: "Open account menu for Redirect User" })).toBeVisible();
  await expect(page).toHaveURL(/\/regular\/?$/);
  await expect.poll(() => [...new Set(bearerRequests)].sort()).toEqual(["access", "me"]);
  await expect(page.evaluate(() => localStorage.getItem("ai-council:access-token:v1"))).resolves.toBe(token);
  await expect(page.getByRole("button", { name: "Log in" })).toHaveCount(0);
});

test("guest can create a regular free debate with the atomic first-send flow", async ({ page }) => {
  const startRequests = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/api/conversations/start")) {
      startRequests.push(request.postDataJSON());
    }
  });
  await page.goto("/");
  await expect(page.getByText("50/50 free hits left")).toBeVisible();
  await page.getByPlaceholder("Ask the council...").fill("Hi");
  await page.getByPlaceholder("Ask the council...").press("Enter");

  await expect(page.getByText("Round 1 · Debate")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Final summary")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Council conclusion", { exact: true })).toBeVisible();
  await expect(page.getByText("Discussion summary", { exact: true })).toBeVisible();
  await expect(page.getByText("The council converged on a narrow, polished workflow", { exact: false })).toBeVisible();
  expect(startRequests).toHaveLength(1);
  expect(startRequests[0]).toMatchObject({
    mode: "regular",
    question: "Hi",
    models: ["openai/gpt-4.1", "anthropic/claude-haiku-4.5"],
    tools: { internet: false },
  });
  await expect(page.getByText("43/50 free hits left")).toBeVisible();
});

test("a sent message appears before the create request finishes", async ({ page }) => {
  await mockSignedInApis(page, []);
  await page.unroute("**/api/conversations/start");
  let releaseRequest;
  const requestGate = new Promise((resolve) => {
    releaseRequest = resolve;
  });
  await page.route("**/api/conversations/start", async (route) => {
    const payload = route.request().postDataJSON();
    await requestGate;
    await route.fulfill({
      status: 201,
      json: {
        discussion: { id: "optimistic-discussion" },
        conversation: snapshot({
          id: "optimistic-conversation",
          mode: payload.mode,
          question: payload.question,
          status: "running",
        }),
        quota: null,
      },
    });
  });
  await page.route("**/api/conversations/optimistic-conversation", (route) => route.fulfill({
    json: snapshot({
      id: "optimistic-conversation",
      mode: "regular",
      question: "Show this message immediately",
      status: "running",
    }),
  }));
  await page.goto("/");

  const composer = page.getByPlaceholder("Ask the council...");
  await composer.fill("Show this message immediately");
  await page.getByRole("button", { name: "Send" }).click();

  await expect(page.locator("article").filter({ hasText: "Show this message immediately" })).toBeVisible();
  await expect(page.getByText("Sending message...")).toBeVisible();
  await expect(composer).toHaveValue("");

  releaseRequest();
  await expect(page.getByText("Agents are preparing responses...")).toBeVisible();
});

test("a failed send removes the optimistic message and restores the composer", async ({ page }) => {
  await mockSignedInApis(page, []);
  await page.unroute("**/api/conversations/start");
  let failRequest;
  const requestGate = new Promise((resolve) => {
    failRequest = resolve;
  });
  await page.route("**/api/conversations/start", async (route) => {
    await requestGate;
    await route.fulfill({ status: 500, json: { error: "Unable to start discussion." } });
  });
  await page.goto("/");

  const composer = page.getByPlaceholder("Ask the council...");
  await composer.fill("Restore this failed message");
  await page.getByRole("button", { name: "Send" }).click();
  const userBubble = page.locator("article").filter({ hasText: "Restore this failed message" });
  await expect(userBubble).toBeVisible();

  failRequest();
  await expect(userBubble).toHaveCount(0);
  await expect(composer).toHaveValue("Restore this failed message");
  await expect(composer).toBeFocused();
  await expect(page.getByText("Unable to start discussion.")).toBeVisible();
});

test("a guest follow-up stays in memory and refresh clears it", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("50/50 free hits left")).toBeVisible();
  await page.getByRole("button", { name: "2 models · 2 rounds" }).click();
  await page.getByRole("button", { name: "Fewer rounds" }).click();
  await page.getByRole("button", { name: "Collapse selection" }).click();
  await page.getByPlaceholder("Ask the council...").fill("What is the strongest MVP direction?");
  await page.getByPlaceholder("Ask the council...").press("Enter");
  await expect(page.getByText("Final summary")).toBeVisible({ timeout: 20_000 });

  await page.getByPlaceholder("Ask the council...").fill("How should we refine that direction?");
  await page.getByPlaceholder("Ask the council...").press("Enter");

  await expect(page.getByText("Final summary")).toHaveCount(2, { timeout: 20_000 });
  await expect(page.getByText("What is the strongest MVP direction?")).toBeVisible();

  await page.reload();
  await expect(page.getByText("AI Council · Regular")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("What is the strongest MVP direction?")).toHaveCount(0);
  await expect(page.getByText("Final summary", { exact: true })).toHaveCount(0);
  await expect(page.evaluate(() => ({
    hasLegacyChatState: ["ai-council:conversation-ids:v1", "ai-council:thread-collapse:v1"].some((key) => localStorage.getItem(key)),
    session: sessionStorage.length,
  }))).resolves.toEqual({ hasLegacyChatState: false, session: 0 });
});

test("Stop freezes a running exchange before the server responds", async ({ page }) => {
  await mockSignedInApis(page, []);
  let releaseCancel;
  let markCancelReceived;
  const cancelReceived = new Promise((resolve) => {
    markCancelReceived = resolve;
  });
  const runningConversation = {
    conversation: { id: "conversation-running", mode: "regular", baseContext: "", memory: "" },
    exchanges: [{
      discussion: {
        id: "discussion-running",
        question: "Cancel this slow debate",
        status: "running",
        rounds: 2,
        models: ["openai/gpt-4o-mini", "google/gemini-2.5-flash"],
        tools: { internet: false },
      },
      turns: [],
      brief: null,
    }],
  };
  await page.route("**/api/conversations/start", (route) => route.fulfill({
    status: 201,
    json: {
      discussion: { id: "discussion-running" },
      conversation: runningConversation,
      quota: null,
    },
  }));
  await page.route("**/api/conversations/conversation-running", (route) => route.fulfill({ json: runningConversation }));
  const liveTurn = {
    id: "turn-streaming",
    discussionId: "discussion-running",
    model: "openai/gpt-4o-mini",
    alias: "Atlas",
    round: 0,
    phase: "independent",
    status: "streaming",
    content: "",
    payload: {},
    latencyMs: null,
    error: null,
    createdAt: "2026-07-10T10:00:00.000Z",
  };
  await page.route("**/api/discussions/discussion-running/events", (route) => route.fulfill({
    contentType: "text/event-stream",
    body: [
      `event: turn_started\ndata: ${JSON.stringify({ turn: liveTurn })}\n\n`,
      `event: turn_delta\ndata: ${JSON.stringify({ turnId: liveTurn.id, delta: "Partial " })}\n\n`,
      `event: turn_delta\ndata: ${JSON.stringify({ turnId: liveTurn.id, delta: "model response" })}\n\n`,
    ].join(""),
  }));
  await page.route(/\/api\/discussions\/[^/]+\/cancel$/, async (route) => {
    markCancelReceived();
    await new Promise((resolve) => {
      releaseCancel = resolve;
    });
    runningConversation.exchanges[0].discussion = {
      ...runningConversation.exchanges[0].discussion,
      status: "cancelled",
      completionReason: "user_stopped",
    };
    runningConversation.exchanges[0].turns = [{
      ...liveTurn,
      status: "stopped",
      content: "Partial model response",
      payload: { text: "Partial model response", refrained: false },
      latencyMs: 25,
    }];
    await route.fulfill({
      json: {
        ok: true,
        snapshot: { discussion: runningConversation.exchanges[0].discussion, turns: [], brief: null },
      },
    });
  });
  await page.goto("/");
  await page.getByPlaceholder("Ask the council...").fill("Cancel this slow debate");
  await page.getByPlaceholder("Ask the council...").press("Enter");
  await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
  await expect(page.getByText("Partial model response")).toBeVisible();

  await page.getByRole("button", { name: "Stop" }).evaluate((button) => button.click());
  await cancelReceived;

  await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);
  await expect(page.getByText("Cancel this slow debate")).toBeVisible();
  await expect(page.getByText("Partial model response")).toBeVisible();
  await expect(page.getByText("stopped", { exact: true })).toBeVisible();
  await expect(page.getByText("Generation stopped")).toBeVisible();

  const cancelResponse = page.waitForResponse(/\/api\/discussions\/[^/]+\/cancel$/);
  releaseCancel();
  await cancelResponse;
  await expect(page.getByText("Partial model response")).toBeVisible();
  await expect(page.getByText("Generation stopped")).toBeVisible();
});

test("Auditable streaming shows readable response text without exposing JSON", async ({ page }) => {
  await mockSignedInApis(page, []);
  const conversation = {
    conversation: { id: "audit-stream", mode: "auditable", baseContext: "", memory: "" },
    exchanges: [{
      discussion: {
        id: "audit-discussion",
        question: "Stream a structured answer",
        status: "running",
        rounds: 1,
        models: ["openai/gpt-4o-mini", "google/gemini-2.5-flash"],
        tools: { internet: false },
      },
      turns: [],
      brief: null,
    }],
  };
  await page.route("**/api/conversations/start", (route) => route.fulfill({
    status: 201,
    json: { discussion: { id: "audit-discussion" }, conversation, quota: null },
  }));
  await page.route("**/api/conversations/audit-stream", (route) => route.fulfill({ json: conversation }));
  await page.route("**/api/discussions/audit-discussion/events", (route) => route.fulfill({
    contentType: "text/event-stream",
    body: [
      `event: turn_started\ndata: ${JSON.stringify({
      turn: {
        id: "audit-turn",
        discussionId: "audit-discussion",
        model: "openai/gpt-4o-mini",
        alias: "Atlas",
        round: 0,
        phase: "independent",
        status: "streaming",
        content: "",
        payload: {},
        createdAt: "2026-07-10T10:00:00.000Z",
      },
      })}\n\n`,
      `event: turn_delta\ndata: ${JSON.stringify({ turnId: "audit-turn", delta: "Readable partial response" })}\n\n`,
    ].join(""),
  }));
  await page.goto("/");
  await expect(page.getByRole("button", { name: "New chat" })).toBeVisible();
  await page.getByRole("button", { name: "auditable", exact: true }).click();
  await page.getByPlaceholder("Ask the council...").fill("Stream a structured answer");
  await page.getByPlaceholder("Ask the council...").press("Enter");

  await expect(page.getByText("Readable partial response")).toBeVisible();
  await expect(page.getByText('"position"', { exact: false })).toHaveCount(0);
});

test("Internet research shows current source links in the running chat", async ({ page }) => {
  await mockSignedInApis(page, []);
  const conversation = {
    conversation: { id: "research-stream", mode: "regular", baseContext: "", memory: "" },
    exchanges: [{
      discussion: {
        id: "research-discussion",
        question: "What FIFA match is coming up next?",
        status: "running",
        rounds: 2,
        models: ["openai/gpt-5", "x-ai/grok-4.3"],
        tools: { internet: true },
      },
      turns: [],
      brief: null,
    }],
  };
  await page.route("**/api/conversations/start", (route) => route.fulfill({
    status: 201,
    json: { discussion: { id: "research-discussion" }, conversation, quota: null },
  }));
  await page.route("**/api/conversations/research-stream", (route) => route.fulfill({ json: conversation }));
  await page.route("**/api/discussions/research-discussion/events", (route) => route.fulfill({
    contentType: "text/event-stream",
    body: [
      `event: tool_started\ndata: ${JSON.stringify({ queries: ["site:fifa.com next fixture 2026-07-11"], currentDate: "2026-07-11" })}\n\n`,
      `event: tool_completed\ndata: ${JSON.stringify({ resultCount: 1, sources: [{ title: "Official FIFA fixture", url: "https://www.fifa.com/example-fixture" }] })}\n\n`,
    ].join(""),
  }));
  await page.goto("/");
  await page.getByPlaceholder("Ask the council...").fill("What FIFA match is coming up next?");
  await page.getByPlaceholder("Ask the council...").press("Enter");

  const research = page.getByText("Internet research · 1 sources");
  await expect(research).toBeVisible();
  await research.click();
  await expect(page.getByRole("link", { name: "Official FIFA fixture" })).toHaveAttribute("href", "https://www.fifa.com/example-fixture");
});

test("a failed summary attempt clears partial text and shows retry progress", async ({ page }) => {
  await mockSignedInApis(page, []);
  const conversation = {
    conversation: { id: "summary-retry-stream", mode: "regular", baseContext: "", memory: "" },
    exchanges: [{
      discussion: {
        id: "summary-retry-discussion",
        question: "Summarize this council reliably",
        status: "running",
        rounds: 1,
        models: ["openai/gpt-5", "anthropic/claude-sonnet-5"],
        tools: { internet: false },
      },
      turns: [],
      brief: null,
    }],
  };
  await page.route("**/api/conversations/start", (route) => route.fulfill({
    status: 201,
    json: { discussion: { id: "summary-retry-discussion" }, conversation, quota: null },
  }));
  await page.route("**/api/conversations/summary-retry-stream", (route) => route.fulfill({ json: conversation }));
  await page.route("**/api/discussions/summary-retry-discussion/events", (route) => route.fulfill({
    contentType: "text/event-stream",
    body: [
      `event: brief_started\ndata: ${JSON.stringify({ brief: { discussionId: "summary-retry-discussion", mode: "regular", content: "", status: "streaming" } })}\n\n`,
      `event: brief_delta\ndata: ${JSON.stringify({ delta: "Discard this partial summary" })}\n\n`,
      `event: brief_retrying\ndata: ${JSON.stringify({ attempt: 2, maxAttempts: 2 })}\n\n`,
    ].join(""),
  }));
  await page.goto("/");
  await page.getByPlaceholder("Ask the council...").fill("Summarize this council reliably");
  await page.getByPlaceholder("Ask the council...").press("Enter");

  await expect(page.getByText("Retrying final summary (2/2)...")).toBeVisible();
  await expect(page.getByText("Discard this partial summary")).toHaveCount(0);
});

test("a failed model response can be retried and replaced in place", async ({ page }) => {
  await mockSignedInApis(page, []);
  const failedTurn = {
    id: "failed-turn",
    discussionId: "retry-discussion",
    model: "openai/gpt-5",
    alias: "Atlas",
    round: 1,
    phase: "debate",
    status: "failed",
    content: "",
    payload: {},
    latencyMs: 100,
    error: "An error occurred while generating this model response.",
    createdAt: "2026-07-11T10:00:00.000Z",
  };
  const conversation = {
    conversation: { id: "retry-conversation", mode: "regular", baseContext: "", memory: "" },
    exchanges: [{
      discussion: {
        id: "retry-discussion",
        question: "Retry the failed response",
        status: "completed",
        completionReason: "round_limit_reached",
        endedAtRound: 1,
        rounds: 1,
        models: ["openai/gpt-5", "anthropic/claude-sonnet-5"],
        tools: { internet: false },
      },
      turns: [failedTurn],
      brief: { status: "completed", payload: { outcome: "Initial summary." } },
    }],
  };
  await page.route("**/api/conversations/retry-conversation", (route) => route.fulfill({ json: conversation }));
  let releaseRetry;
  await page.route("**/api/discussions/retry-discussion/turns/failed-turn/retry", async (route) => {
    await new Promise((resolve) => { releaseRetry = resolve; });
    const updated = structuredClone(conversation);
    updated.exchanges[0].turns[0] = {
      ...failedTurn,
      status: "completed",
      content: "Recovered model response.",
      payload: { text: "Recovered model response.", refrained: false },
      error: null,
    };
    updated.exchanges[0].brief.payload.outcome = "Updated summary with recovered response.";
    await route.fulfill({ json: { conversation: updated, quota: null } });
  });
  await page.goto("/regular/retry-conversation");

  const retry = page.getByRole("button", { name: "Retry response" });
  await expect(retry).toBeVisible();
  await retry.click();
  await expect(page.getByRole("button", { name: "Retrying..." })).toBeDisabled();
  releaseRetry();
  await expect(page.getByText("Recovered model response.")).toBeVisible();
  await expect(page.getByText("Updated summary with recovered response.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry response" })).toHaveCount(0);
});

test("the active chat clears its running dot when completion arrives despite stale history", async ({ page }) => {
  await mockSignedInApis(page, []);
  const conversation = {
    conversation: { id: "live-status-conversation", mode: "regular", baseContext: "", memory: "" },
    exchanges: [{
      discussion: {
        id: "live-status-discussion",
        question: "Finish and clear the dot",
        status: "running",
        rounds: 1,
        models: ["openai/gpt-5", "anthropic/claude-sonnet-5"],
        tools: { internet: false },
      },
      turns: [],
      brief: null,
    }],
  };
  await page.route(/\/api\/conversations\?.*/, (route) => route.fulfill({
    json: {
      items: [{
        id: "live-status-conversation",
        mode: "regular",
        title: "Live status chat",
        updatedAt: "2026-07-11T10:00:00.000Z",
        exchangeCount: 1,
        latestStatus: "running",
      }],
      nextCursor: null,
    },
  }));
  await page.route("**/api/conversations/live-status-conversation", (route) => route.fulfill({ json: conversation }));
  let releaseCompletion;
  const completionGate = new Promise((resolve) => { releaseCompletion = resolve; });
  await page.route("**/api/discussions/live-status-discussion/events", async (route) => {
    await completionGate;
    await route.fulfill({
      contentType: "text/event-stream",
      body: `event: discussion_completed\ndata: ${JSON.stringify({ completionReason: "round_limit_reached", endedAtRound: 1 })}\n\n`,
    });
  });
  await page.goto("/regular/live-status-conversation");

  await expect(page.getByLabel("Chat running")).toBeVisible();
  releaseCompletion();
  await expect(page.getByLabel("Chat running")).toHaveCount(0);
  await expect(page.locator('button[aria-current="page"]')).toContainText("Live status chat");
});

test("Auditable chat hides provider and organizer diagnostics behind safe errors", async ({ page }) => {
  await mockSignedInApis(page, []);
  const fallbackConversation = {
    conversation: { id: "audit-fallback", mode: "auditable", baseContext: "", memory: "" },
    exchanges: [{
      discussion: {
        id: "audit-fallback-discussion",
        question: "Which route should we take?",
        status: "completed",
        rounds: 1,
        models: ["openai/gpt-4o-mini"],
        tools: { internet: false },
      },
      turns: [{
        id: "turn-fallback",
        model: "openai/gpt-4o-mini",
        alias: "GPT 4o Mini",
        round: 0,
        phase: "independent",
        status: "completed",
        content: JSON.stringify({ position: "Choose the mountain route." }),
        payload: { position: "Choose the mountain route.", assumptions: ["Weather stays stable"] },
        createdAt: "2026-07-10T10:00:00.000Z",
      }, {
        id: "turn-failed",
        model: "mistral/mistral-large-3-675b-instruct",
        alias: "Mistral Large 3",
        round: 1,
        phase: "critique",
        status: "failed",
        content: "",
        payload: {},
        error: '[{"code":"invalid_type","path":["strongestDisagreement"]}]',
        createdAt: "2026-07-10T10:01:00.000Z",
      }, {
        id: "turn-legacy-malformed",
        model: "openai/gpt-5",
        alias: "GPT 5",
        round: 1,
        phase: "critique",
        status: "completed",
        content: '{"position":"raw legacy output","newInsight":"broken"]}',
        payload: {},
        error: null,
        createdAt: "2026-07-10T10:02:00.000Z",
      }],
      brief: {
        status: "completed",
        payload: {
          outcome: "The organizer could not generate its normal brief: output limit.",
          agreements: [],
          disagreements: [],
          tradeOffs: [],
          assumptions: [{ title: "Assumption from GPT 4o Mini", text: "Weather stays stable", sourceTurnIds: ["turn-fallback"] }],
          unresolvedQuestions: [],
          opinionChanges: [],
          invalidItems: [],
        },
      },
    }],
  };
  await page.route("**/api/conversations/audit-fallback", (route) => route.fulfill({ json: fallbackConversation }));

  await page.goto("/auditable/audit-fallback");

  await expect(page.getByText("Auditable summary", { exact: true })).toBeVisible();
  await expect(page.getByText("partial summary", { exact: true })).toBeVisible();
  await expect(page.getByText("An error occurred while generating the auditable summary.", { exact: false })).toBeVisible();
  await expect(page.getByText("An error occurred while generating this model response.", { exact: true })).toBeVisible();
  await expect(page.getByText("This model response could not be structured.", { exact: true })).toBeVisible();
  await expect(page.getByText("organizer could not generate", { exact: false })).toHaveCount(0);
  await expect(page.getByText("invalid_type", { exact: false })).toHaveCount(0);
  await expect(page.getByText("raw legacy output", { exact: false })).toHaveCount(0);
  await expect(page.getByText("Assumptions (1)")).toBeVisible();
  await page.getByText("Assumptions (1)").click();
  await expect(page.getByRole("button", { name: "cite turn-fal" })).toBeVisible();
});

test("Auditable chat recovers legacy summary items that cite claim IDs", async ({ page }) => {
  await mockSignedInApis(page, []);
  const conversation = {
    conversation: { id: "audit-claim-citations", mode: "auditable", baseContext: "", memory: "" },
    exchanges: [{
      discussion: {
        id: "audit-claim-citations-discussion",
        question: "Why did the economies diverge?",
        status: "completed",
        rounds: 1,
        models: ["openai/gpt-5"],
        tools: { internet: false },
      },
      turns: [{
        id: "turn-economic-policy",
        model: "openai/gpt-5",
        alias: "GPT 5",
        round: 0,
        phase: "independent",
        status: "completed",
        content: "Policy timing mattered.",
        payload: {
          position: "Policy timing mattered.",
          claims: [{ id: "openai_gpt_4_1_mini_r0_claim1", text: "Reforms started earlier.", confidence: "high" }],
        },
        createdAt: "2026-07-11T10:00:00.000Z",
      }],
      brief: {
        status: "completed",
        payload: {
          outcome: "The council found policy timing decisive.",
          agreements: [],
          disagreements: [],
          tradeOffs: [],
          assumptions: [],
          unresolvedQuestions: [],
          opinionChanges: [],
          invalidItems: [{
            title: "Policy timing",
            text: "Earlier reforms created a durable lead.",
            sourceTurnIds: ["openai_gpt_4_1_mini_r0_claim1"],
          }],
          generationStatus: "complete",
        },
      },
    }],
  };
  await page.route("**/api/conversations/audit-claim-citations", (route) => route.fulfill({ json: conversation }));

  await page.goto("/auditable/audit-claim-citations");

  await expect(page.getByText("Recovered audit details (1)")).toBeVisible();
  await page.getByText("Recovered audit details (1)").click();
  await expect(page.getByText("Earlier reforms created a durable lead.")).toBeVisible();
  await expect(page.getByRole("button", { name: "cite turn-eco" })).toBeVisible();
});

test("round collapsing remains in memory for the Regular workspace", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("50/50 free hits left")).toBeVisible();
  await page.getByRole("button", { name: "2 models · 2 rounds" }).click();
  await page.getByRole("button", { name: "Fewer rounds" }).click();
  await page.getByRole("button", { name: "Collapse selection" }).click();
  await page.getByPlaceholder("Ask the council...").fill("Show me a collapse test.");
  await page.getByRole("button", { name: "Send" }).click();

  await expect(page.getByText("Final summary")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Collapse all rounds" }).click();
  await expect(page.getByText("Show me a collapse test.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Expand Round 0 · Independent" })).toBeVisible();
  await page.getByRole("button", { name: "Expand all rounds" }).click();
  await expect(page.getByRole("button", { name: "Collapse Round 0 · Independent" })).toBeVisible();
});

test("restored early completion shows refrain turns and final summary", async ({ page }) => {
  await mockSignedInApis(page, []);
  await page.route("**/api/conversations/regular-1", (route) => route.fulfill({
    json: {
      conversation: { id: "regular-1", mode: "regular", baseContext: "", memory: "" },
      exchanges: [{
        discussion: {
          id: "discussion-early",
          question: "Has everyone finished their argument?",
          status: "completed",
          rounds: 3,
          models: ["openai/gpt-4o-mini", "google/gemini-2.5-flash"],
          tools: { internet: false },
          completionReason: "all_agents_refrained",
          endedAtRound: 1,
        },
        turns: [
          { id: "turn-1", model: "openai/gpt-4o-mini", round: 1, status: "completed", latencyMs: 10, payload: { text: "", refrained: true }, content: "" },
          { id: "turn-2", model: "google/gemini-2.5-flash", round: 1, status: "completed", latencyMs: 12, payload: { text: "", refrained: true }, content: "" },
        ],
        brief: {
          status: "completed",
          payload: {
            outcome: "Opening positions were summarized.",
            agreements: [],
            disagreements: [],
            tradeOffs: [],
            assumptions: [],
            unresolvedQuestions: [],
            opinionChanges: [],
            invalidItems: [],
          },
        },
      }],
    },
  }));
  await page.goto("/");
  await page.getByRole("button", { name: /^Regular saved chat/ }).click();

  await expect(page.getByText("GPT 4o Mini refrained - no new point to add this round.", { exact: true })).toBeVisible();
  await expect(page.getByText("Gemini 2.5 Flash refrained - no new point to add this round.", { exact: true })).toBeVisible();
  await expect(page.getByText("All models refrained in round 1. The council ended the debate early.", { exact: true })).toBeVisible();
  await expect(page.getByText("Opening positions were summarized.", { exact: true })).toBeVisible();
  await expect(page.getByText("[[REFRAIN]]", { exact: false })).toHaveCount(0);
  await expect(page.getByText("Final summary")).toBeVisible();
});

test("signed-in users get mode-filtered history and client-only New Chat", async ({ page }) => {
  const starts = [];
  await mockSignedInApis(page, starts);
  await page.goto("/regular/regular-1");

  await expect(page.getByRole("button", { name: "New chat" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Regular saved chat/ })).toBeVisible();
  await expect(page.getByText("Saved regular question")).toBeVisible();

  await page.getByRole("button", { name: /^Regular saved chat/ }).click();
  await expect(page.getByText("Saved regular question")).toBeVisible();
  await expect(page).toHaveURL(/\/regular\/regular-1$/);

  await page.getByRole("button", { name: "auditable", exact: true }).click();
  await expect(page).toHaveURL(/\/auditable$/);
  await expect(page.getByRole("button", { name: /^Auditable saved chat/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Regular saved chat/ })).toHaveCount(0);

  await page.getByRole("button", { name: "New chat" }).click();
  await expect(page.getByText("AI Council · Auditable")).toBeVisible();
  await page.getByPlaceholder("Ask the council...").fill("Create a new saved audit chat");
  await page.getByPlaceholder("Ask the council...").press("Enter");

  await expect.poll(() => starts.length).toBe(1);
  expect(starts[0]).toMatchObject({ mode: "auditable", question: "Create a new saved audit chat" });
  await expect(page).toHaveURL(/\/auditable\/conversation-new$/);
});

test("signed-in auditable history loads on direct /auditable visit and reload", async ({ page }) => {
  await mockSignedInApis(page, []);
  await page.goto("/auditable");

  await expect(page.getByRole("button", { name: "auditable", exact: true })).toHaveClass(/bg-strong/);
  await expect(page.getByRole("button", { name: /^Auditable saved chat/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Regular saved chat/ })).toHaveCount(0);

  await page.reload();
  await expect(page).toHaveURL(/\/auditable$/);
  await expect(page.getByRole("button", { name: "auditable", exact: true })).toHaveClass(/bg-strong/);
  await expect(page.getByRole("button", { name: /^Auditable saved chat/ })).toBeVisible();
});

test("guests cannot open /auditable and are sent back to regular", async ({ page }) => {
  await page.goto("/auditable");

  await expect(page).toHaveURL(/\/regular$/);
  await expect(page.getByRole("button", { name: "regular", exact: true })).toHaveClass(/bg-strong/);
  await expect(page.getByRole("button", { name: "auditable", exact: true })).not.toHaveClass(/bg-strong/);
});

test("signed-in Internet access is mode-specific and resets after reload", async ({ page }) => {
  await mockSignedInApis(page, []);
  await page.goto("/");

  await page.getByRole("button", { name: "Open tools" }).click();
  const internetToggle = page.getByRole("switch", { name: "Internet access" });
  await expect(internetToggle).toBeEnabled();
  await expect(internetToggle).toHaveAttribute("aria-checked", "true");
  await internetToggle.click();
  await expect(internetToggle).toHaveAttribute("aria-checked", "false");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "auditable", exact: true }).click();
  await page.getByRole("button", { name: "Open tools" }).click();
  await expect(page.getByRole("switch", { name: "Internet access" })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "regular", exact: true }).click();
  await page.getByRole("button", { name: "Open tools" }).click();
  await expect(page.getByRole("switch", { name: "Internet access" })).toHaveAttribute("aria-checked", "false");

  await page.reload();
  await page.getByRole("button", { name: "Open tools" }).click();
  await expect(page.getByRole("switch", { name: "Internet access" })).toHaveAttribute("aria-checked", "true");
});

test("signed-in mobile history opens as a drawer and deletes with confirmation", async ({ page }) => {
  const deletes = [];
  await page.setViewportSize({ width: 390, height: 844 });
  await mockSignedInApis(page, [], deletes);
  await page.goto("/");

  await page.getByRole("button", { name: "Open chat history" }).click();
  await expect(page.getByRole("dialog", { name: "Chat history" })).toBeVisible();
  await page.getByRole("button", { name: "Chat actions for Regular saved chat" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const confirmation = page.getByRole("alertdialog", { name: "Delete chat?" });
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole("button", { name: "Yes", exact: true }).click();

  await expect.poll(() => deletes).toEqual(["regular-1"]);
  await expect(page.getByRole("button", { name: /^Regular saved chat/ })).toHaveCount(0);
  await expect(confirmation).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Chat history" })).toHaveCount(0);
});

async function mockSignedInApis(page, starts, deletes = [], logouts = [], compactions = []) {
  const user = { id: "user-1", email: "user@example.com", displayName: "Demo User", avatarUrl: null };
  const histories = {
    regular: [{ id: "regular-1", mode: "regular", title: "Regular saved chat", updatedAt: "2026-07-10T10:00:00.000Z", exchangeCount: 1, latestStatus: "completed" }],
    auditable: [{ id: "auditable-1", mode: "auditable", title: "Auditable saved chat", updatedAt: "2026-07-10T11:00:00.000Z", exchangeCount: 1, latestStatus: "completed" }],
  };
  const contextUsage = {
    usedTokens: 26_000,
    limitTokens: 100_000,
    percentUsed: 26,
    remainingTokens: 74_000,
    estimated: true,
    autoCompactAt: 80_000,
    compactedAt: null,
    compactionCount: 0,
    canCompact: true,
    status: "ready",
  };

  await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user } }));
  await page.route("**/api/auth/logout", (route) => {
    logouts.push("logout");
    return route.fulfill({ json: { ok: true } });
  });
  await page.route("**/api/access", (route) => route.fulfill({
    json: { authenticated: true, allowedModes: ["regular", "auditable"], tools: { internet: true }, quota: null },
  }));
  await page.route("**/api/user/context", (route) => route.fulfill({
    json: route.request().method() === "GET" ? { regular: "", auditable: "" } : { ok: true },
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
    return route.fulfill({ json: snapshot({ id, mode, question: `Saved ${mode} question`, status: "completed", contextUsage }) });
  });
  await page.route(/\/api\/conversations\/(regular-1|auditable-1)\/compact$/, (route) => {
    const id = route.request().url().split("/").at(-2);
    compactions.push(id);
    Object.assign(contextUsage, {
      usedTokens: 10_000,
      percentUsed: 10,
      remainingTokens: 90_000,
      compactedAt: "2026-07-11T10:00:00.000Z",
      compactionCount: 1,
    });
    const mode = id.startsWith("regular") ? "regular" : "auditable";
    return route.fulfill({ json: snapshot({ id, mode, question: `Saved ${mode} question`, status: "completed", contextUsage }) });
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

function snapshot({ id, mode, question, status, contextUsage = null }) {
  return {
    conversation: { id, mode, baseContext: "", memory: "", ...(contextUsage ? { contextUsage: { ...contextUsage } } : {}) },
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
