import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import { MemoryStore } from "../db/memory-store.js";
import { DiscussionOrchestrator } from "../services/discussion-orchestrator.js";
import { GuestAccessService } from "../services/guest-access.js";
import { MeshGateway } from "../services/mesh-client.js";
import { eventStreamCorsHeaders } from "./discussions.js";

describe("discussion routes", () => {
  it("preserves cross-origin access when the SSE response takes over the raw socket", () => {
    expect(eventStreamCorsHeaders("https://ai-roundtable-client.onrender.com")).toEqual({
      "Access-Control-Allow-Origin": "https://ai-roundtable-client.onrender.com",
      "Access-Control-Allow-Credentials": "true",
      Vary: "Origin",
    });
    expect(eventStreamCorsHeaders(undefined)).toEqual({});
  });

  it("returns participant models separately from the configured summarizer", async () => {
    const store = new MemoryStore();
    const meshGateway = new MeshGateway({ fake: true });
    const app = await buildApp({
      store,
      orchestrator: new DiscussionOrchestrator({ store, meshGateway, retentionHours: 24 }),
    });

    try {
      const response = await app.inject({ method: "GET", url: "/api/models" });
      const payload = response.json();
      expect(payload.models.map((model) => model.id)).toEqual(expect.arrayContaining([
        "openai/gpt-5",
        "x-ai/grok-4.3",
        "google/gemini-3.1-flash-lite",
      ]));
      expect(payload.models.find((model) => model.id === "google/gemini-3.1-flash-lite")).toMatchObject({
        label: "Gemini 3.1 Flash Lite",
        provider: "Google",
      });
      expect(payload.models.map((model) => model.id)).not.toContain("anthropic/claude-3-haiku");
      expect(payload.models.map((model) => model.id)).not.toContain("openai/gpt-4o-mini");
      expect(payload.models.map((model) => model.id)).not.toContain("google/gemini-2.5-flash");
      expect(payload.summarizer).toMatchObject({ id: "anthropic/claude-haiku-4.5", label: "Claude Haiku 4.5" });
    } finally {
      await app.close();
    }
  });

  it("keeps signed-in conversations inside their owner's persistent store", async () => {
    const guestStore = new MemoryStore();
    const savedStore = new MemoryStore();
    const meshGateway = new MeshGateway({ fake: true });
    const app = await buildApp({
      store: guestStore,
      orchestrator: new DiscussionOrchestrator({ store: guestStore, meshGateway, retentionHours: 24 }),
      persistentStore: savedStore,
      persistentOrchestrator: new DiscussionOrchestrator({ store: savedStore, meshGateway, retentionHours: 24 }),
      authService: {
        resolveRequestAuth: async (request) => (request.headers["x-test-user"] ? { id: request.headers["x-test-user"] } : null),
      },
    });

    try {
      const created = await app.inject({
        method: "POST",
        url: "/api/conversations",
        headers: { "x-test-user": "user-one" },
        payload: { mode: "regular", context: "Saved for one user." },
      });
      expect(created.statusCode).toBe(201);
      const id = created.json().conversation.id;
      expect(created.json().conversation.userId).toBe("user-one");
      expect(await guestStore.getConversation(id)).toBeNull();

      const active = await app.inject({
        method: "GET",
        url: "/api/conversations/active/regular",
        headers: { "x-test-user": "user-one" },
      });
      expect(active.statusCode).toBe(200);
      expect(active.json().conversation.id).toBe(id);

      const otherUser = await app.inject({
        method: "GET",
        url: `/api/conversations/${id}`,
        headers: { "x-test-user": "user-two" },
      });
      expect(otherUser.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });

  it("creates a discussion and completes with a source-checked brief", async () => {
    const store = new MemoryStore();
    const meshGateway = new MeshGateway({ fake: true });
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway, retentionHours: 24 });
    const app = await buildAuthenticatedTestApp({ store, orchestrator, meshGateway });

    const createResponse = await app.inject({
      method: "POST",
      url: "/api/discussions",
      payload: {
        question: "Which MVP direction should our hackathon team choose for the auditable AI room?",
        context: "Judges care about uniqueness, polish, completeness, and real-world utility.",
        models: ["openai/gpt-5", "amazon/nova-micro-v1", "x-ai/grok-4.3"],
        rounds: 1,
      },
    });

    expect(createResponse.statusCode).toBe(201);
    const id = createResponse.json().discussion.id;

    const snapshot = await waitFor(async () => {
      const response = await app.inject({ method: "GET", url: `/api/discussions/${id}` });
      const body = response.json();
      return body.discussion.status === "completed" ? body : null;
    });

    expect(snapshot.turns).toHaveLength(6);
    expect(snapshot.discussion.mode).toBe("auditable");
    expect(snapshot.discussion).toMatchObject({ completionReason: "round_limit_reached", endedAtRound: 1 });
    expect(snapshot.turns.every((turn) => turn.payload.claims.length > 0)).toBe(true);
    expect(snapshot.brief.payload.agreements.length).toBeGreaterThan(0);
    expect(snapshot.brief.payload.invalidItems).toHaveLength(0);
    await app.close();
  });

  it("creates a regular free-text debate with a plain outcome brief", async () => {
    const store = new MemoryStore();
    const meshGateway = new MeshGateway({ fake: true });
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway, retentionHours: 24 });
    const app = await buildApp({
      store,
      orchestrator,
      guestAccessService: createGuestAccessService(store, 100),
    });

    const createResponse = await app.inject({
      method: "POST",
      url: "/api/discussions",
      payload: {
        question: "Which MVP direction should our hackathon team choose for a fun council debate?",
        context: "Judges care about uniqueness and polish.",
        mode: "regular",
        models: ["openai/gpt-5", "mistral/mistral-large-3-675b-instruct"],
        rounds: 1,
      },
    });

    expect(createResponse.statusCode).toBe(201);
    const id = createResponse.json().discussion.id;
    const snapshot = await waitFor(async () => {
      const response = await app.inject({ method: "GET", url: `/api/discussions/${id}` });
      const body = response.json();
      return body.discussion.status === "completed" ? body : null;
    });

    expect(snapshot.discussion.mode).toBe("regular");
    expect(snapshot.discussion).toMatchObject({ completionReason: "round_limit_reached", endedAtRound: 1 });
    expect(snapshot.turns).toHaveLength(4);
    expect(snapshot.turns.every((turn) => turn.payload.text === turn.content)).toBe(true);
    expect(snapshot.turns.some((turn) => turn.payload.claims)).toBe(false);
    expect(snapshot.brief.payload.outcome).toContain("**Council conclusion**");
    expect(snapshot.brief.payload.outcome).toContain("**Discussion summary**");
    expect(snapshot.brief.payload.agreements).toEqual([]);
    expect(snapshot.brief.payload.invalidItems).toEqual([]);
    await app.close();
  });

  it("completes every regular stage through Mesh Compare diagnostic transport", async () => {
    const store = new MemoryStore();
    const client = {
      compare: {
        create: vi.fn().mockImplementation(async ({ models }) => ({
          results: models.map((model) => ({ model, content: `Compare response from ${model}` })),
        })),
      },
      chat: {
        completions: {
          create: vi.fn(),
        },
      },
    };
    const meshGateway = new MeshGateway({ fake: false, compareOnly: true, client });
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway, retentionHours: 24 });
    const app = await buildApp({
      store,
      orchestrator,
      guestAccessService: createGuestAccessService(store, 100),
    });

    const response = await app.inject({
      method: "POST",
      url: "/api/discussions",
      payload: {
        question: "Can Compare drive every stage of this diagnostic debate?",
        mode: "regular",
        models: ["openai/gpt-5", "amazon/nova-micro-v1"],
        rounds: 1,
      },
    });
    const snapshot = await waitForDiscussion(app, response.json().discussion.id, "completed");

    expect(snapshot.turns).toHaveLength(4);
    expect(snapshot.turns.every((turn) => turn.content.startsWith("Compare response from"))).toBe(true);
    expect(snapshot.brief.payload.outcome).toContain("Compare response from");
    expect(client.compare.create).toHaveBeenCalledTimes(4);
    expect(client.chat.completions.create).not.toHaveBeenCalled();
    await app.close();
  });

  it("uses tool-capable participant calls and summarizes their completed turns without another search", async () => {
    const store = new MemoryStore();
    const meshGateway = new MeshGateway({ fake: true });
    const compareInitial = vi.spyOn(meshGateway, "compareInitial");
    const streamWithTools = vi.spyOn(meshGateway, "streamWithTools");
    const streamJson = vi.spyOn(meshGateway, "streamJson");
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway, retentionHours: 24 });
    const app = await buildAuthenticatedTestApp({ store, orchestrator, meshGateway });

    const createResponse = await app.inject({
      method: "POST",
      url: "/api/discussions",
      payload: {
        question: "What current evidence should our team consider?",
        models: ["openai/gpt-5", "amazon/nova-micro-v1"],
        rounds: 1,
        tools: { internet: true },
      },
    });
    const id = createResponse.json().discussion.id;
    const snapshot = await waitForDiscussion(app, id, "completed");

    expect(snapshot.discussion.tools).toEqual({ internet: true });
    expect(compareInitial).not.toHaveBeenCalled();
    expect(streamWithTools).toHaveBeenCalledTimes(4);
    expect(streamJson).toHaveBeenCalledTimes(1);
    await app.close();
  });

  it("stops without recording aborted turns or deleting the discussion", async () => {
    const store = new MemoryStore();
    const meshGateway = {
      compareInitial: ({ signal }) =>
        new Promise((resolve, reject) => {
          signal.addEventListener("abort", () => reject(new Error("This operation was aborted")));
        }),
    };
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway, retentionHours: 24 });
    const app = await buildApp({
      store,
      orchestrator,
      guestAccessService: createGuestAccessService(store, 100),
    });

    const createResponse = await app.inject({
      method: "POST",
      url: "/api/discussions",
      payload: {
        question: "Can this discussion stop without showing aborted model failures?",
        mode: "regular",
        models: ["openai/gpt-5", "amazon/nova-micro-v1"],
        rounds: 1,
      },
    });
    const id = createResponse.json().discussion.id;

    const cancelResponse = await app.inject({ method: "POST", url: `/api/discussions/${id}/cancel` });
    expect(cancelResponse.statusCode).toBe(200);
    expect(cancelResponse.json()).toMatchObject({
      ok: true,
      snapshot: { discussion: { id, status: "cancelled", completionReason: "user_stopped" }, turns: [], brief: null },
    });

    const response = await app.inject({ method: "GET", url: `/api/discussions/${id}` });
    expect(response.statusCode).toBe(200);
    expect(await store.getDiscussion(id)).toMatchObject({ status: "cancelled", completionReason: "user_stopped" });
    expect(await store.listTurns(id)).toEqual([]);
    expect((await store.listEvents(id)).some((event) => event.type === "discussion_cancelled")).toBe(true);
    expect(await store.getBrief(id)).toBeNull();
    await app.close();
  });

  it("continues a conversation with the current model roster and prior named history", async () => {
    const store = new MemoryStore();
    const meshGateway = new MeshGateway({ fake: true });
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway, retentionHours: 24 });
    const app = await buildAuthenticatedTestApp({ store, orchestrator, meshGateway });

    const conversationResponse = await app.inject({
      method: "POST",
      url: "/api/conversations",
      payload: { mode: "regular", context: "Keep answers concise." },
    });
    const conversationId = conversationResponse.json().conversation.id;

    const firstResponse = await app.inject({
      method: "POST",
      url: `/api/conversations/${conversationId}/exchanges`,
      payload: {
        question: "Which MVP direction should our team choose first?",
        context: "Keep answers concise.",
        models: ["openai/gpt-5", "amazon/nova-micro-v1"],
        rounds: 1,
      },
    });
    const firstId = firstResponse.json().discussion.id;
    await waitForDiscussion(app, firstId, "completed");

    const secondResponse = await app.inject({
      method: "POST",
      url: `/api/conversations/${conversationId}/exchanges`,
      payload: {
        question: "How should we refine that MVP direction?",
        context: "Keep answers concise.",
        models: ["deepseek/deepseek-chat", "mistral/mistral-large-3-675b-instruct"],
        rounds: 1,
      },
    });
    const secondId = secondResponse.json().discussion.id;
    const secondSnapshot = await app.inject({ method: "GET", url: `/api/discussions/${secondId}` });

    expect(secondSnapshot.json().discussion.models).toEqual([
      "deepseek/deepseek-chat",
      "mistral/mistral-large-3-675b-instruct",
    ]);
    expect(secondSnapshot.json().discussion.context).toContain("GPT 5");
    expect(secondSnapshot.json().discussion.context).toContain("Nova Micro");
    expect(secondSnapshot.json().discussion.context).not.toContain("openai/gpt-5");
    expect(secondSnapshot.json().discussion.context).not.toContain("amazon/nova-micro-v1");

    await waitForDiscussion(app, secondId, "completed");
    const thirdResponse = await app.inject({
      method: "POST",
      url: `/api/conversations/${conversationId}/exchanges`,
      payload: {
        question: "Which detail should we validate next?",
        context: "Keep answers concise.",
        models: ["deepseek/deepseek-chat", "mistral/mistral-large-3-675b-instruct"],
        rounds: 1,
      },
    });
    await waitForDiscussion(app, thirdResponse.json().discussion.id, "completed");
    const conversationSnapshot = await app.inject({ method: "GET", url: `/api/conversations/${conversationId}` });
    expect(conversationSnapshot.json().exchanges).toHaveLength(3);
    expect(conversationSnapshot.json().conversation.memory).toBe("");
    expect(conversationSnapshot.json().conversation.contextUsage).toMatchObject({
      limitTokens: 100000,
      estimated: true,
    });
    await app.close();
  });

  it("renames conversations only for their owner and validates titles", async () => {
    const store = new MemoryStore();
    const meshGateway = new MeshGateway({ fake: true });
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway, retentionHours: 24 });
    const app = await buildAuthenticatedTestApp({ store, orchestrator, meshGateway });
    const created = await app.inject({
      method: "POST",
      url: "/api/conversations",
      payload: { mode: "regular", context: "" },
    });
    const id = created.json().conversation.id;

    const renamed = await app.inject({
      method: "PATCH",
      url: `/api/conversations/${id}`,
      payload: { title: "  Product roadmap  " },
    });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json().conversation.title).toBe("Product roadmap");

    const invalid = await app.inject({
      method: "PATCH",
      url: `/api/conversations/${id}`,
      payload: { title: " " },
    });
    expect(invalid.statusCode).toBe(400);

    const missing = await app.inject({
      method: "PATCH",
      url: "/api/conversations/missing",
      payload: { title: "Nope" },
    });
    expect(missing.statusCode).toBe(404);
    const otherApp = await buildAuthenticatedTestApp({ store, orchestrator, meshGateway, userId: "other-user" });
    const forbidden = await otherApp.inject({
      method: "PATCH",
      url: `/api/conversations/${id}`,
      payload: { title: "Not mine" },
    });
    expect(forbidden.statusCode).toBe(404);
    await otherApp.close();
    await app.close();
  });

  it("compacts only an owned idle conversation and rejects active discussions", async () => {
    const store = new MemoryStore();
    const meshGateway = new MeshGateway({ fake: true });
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway, retentionHours: 24 });
    const conversation = await orchestrator.createConversation({ mode: "regular", context: "", userId: "test-user" });
    await seedCompletedExchange(store, conversation.id, 1, "First answer");
    await seedCompletedExchange(store, conversation.id, 2, "Second answer");
    await seedCompletedExchange(store, conversation.id, 3, "Third answer");
    const app = await buildAuthenticatedTestApp({ store, orchestrator, meshGateway });

    const compacted = await app.inject({ method: "POST", url: `/api/conversations/${conversation.id}/compact` });

    expect(compacted.statusCode).toBe(200);
    expect(compacted.json().conversation).toMatchObject({
      compactedThroughExchange: 1,
      compactionCount: 1,
      contextUsage: { limitTokens: 100000, estimated: true },
    });
    expect(compacted.json().exchanges).toHaveLength(3);

    await store.createDiscussion({
      id: "active-discussion",
      conversationId: conversation.id,
      exchangeIndex: 4,
      userId: "test-user",
      question: "Still running",
      context: "",
      mode: "regular",
      models: ["model-a", "model-b"],
      tools: { internet: false },
      rounds: 1,
      status: "running",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      expiresAt: null,
    });
    const active = await app.inject({ method: "POST", url: `/api/conversations/${conversation.id}/compact` });
    expect(active.statusCode).toBe(409);
    expect(active.json()).toMatchObject({ code: "DISCUSSION_ACTIVE" });

    const otherApp = await buildAuthenticatedTestApp({ store, orchestrator, meshGateway, userId: "other-user" });
    const forbidden = await otherApp.inject({ method: "POST", url: `/api/conversations/${conversation.id}/compact` });
    expect(forbidden.statusCode).toBe(404);
    await otherApp.close();
    await app.close();
  });
});

async function waitFor(fn, attempts = 40) {
  for (let index = 0; index < attempts; index += 1) {
    const value = await fn();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("Timed out waiting for condition");
}

async function waitForDiscussion(app, id, status) {
  return waitFor(async () => {
    const response = await app.inject({ method: "GET", url: `/api/discussions/${id}` });
    const body = response.json();
    return body.discussion.status === status ? body : null;
  });
}

function createGuestAccessService(store, limit = 10) {
  return new GuestAccessService({
    repository: store,
    limit,
    ipHashSecret: "test-guest-ip-secret",
    clientIpSource: "socket",
  });
}

function buildAuthenticatedTestApp({ store, orchestrator, meshGateway, userId = "test-user" }) {
  const guestStore = new MemoryStore();
  return buildApp({
    store: guestStore,
    orchestrator: new DiscussionOrchestrator({ store: guestStore, meshGateway, retentionHours: 24 }),
    persistentStore: store,
    persistentOrchestrator: orchestrator,
    authService: {
      resolveRequestAuth: async () => ({ id: userId }),
    },
  });
}

async function seedCompletedExchange(store, conversationId, exchangeIndex, content) {
  const discussionId = `compact-discussion-${exchangeIndex}`;
  const createdAt = new Date(Date.UTC(2026, 6, 11, 0, 0, exchangeIndex)).toISOString();
  await store.createDiscussion({
    id: discussionId,
    conversationId,
    exchangeIndex,
    userId: "test-user",
    question: `Question ${exchangeIndex}`,
    context: "",
    mode: "regular",
    models: ["openai/gpt-4o-mini", "google/gemini-2.5-flash"],
    tools: { internet: false },
    rounds: 1,
    status: "completed",
    completionReason: "round_limit_reached",
    endedAtRound: 1,
    error: null,
    createdAt,
    updatedAt: createdAt,
    expiresAt: null,
  });
  await store.addTurn({
    id: `compact-turn-${exchangeIndex}`,
    discussionId,
    model: "openai/gpt-4o-mini",
    alias: "Atlas",
    round: 0,
    phase: "independent",
    status: "completed",
    content,
    payload: { text: content },
    latencyMs: 1,
    error: null,
    createdAt,
  });
}
