import { describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { MemoryStore } from "../db/memory-store.js";

const OWNER_HEADERS = { "x-test-user": "owner-1" };
const OTHER_HEADERS = { "x-test-user": "owner-2" };

describe("conversation share routes", () => {
  it("creates a frozen anonymous snapshot, refreshes it, and revokes it", async () => {
    const persistentStore = new MemoryStore();
    await seedConversation(persistentStore);
    const app = await createApp(persistentStore);

    try {
      const forbidden = await app.inject({
        method: "POST",
        url: "/api/conversations/conversation-1/share",
        headers: OTHER_HEADERS,
      });
      expect(forbidden.statusCode).toBe(404);

      const created = await app.inject({
        method: "POST",
        url: "/api/conversations/conversation-1/share",
        headers: OWNER_HEADERS,
      });
      expect(created.statusCode).toBe(201);
      expect(created.json().share.url).toMatch(/^\/share\/[A-Za-z0-9_-]{43}$/);
      const token = created.json().share.url.split("/").at(-1);

      const status = await app.inject({
        method: "GET",
        url: "/api/conversations/conversation-1/share",
        headers: OWNER_HEADERS,
      });
      expect(status.json().share.url).toBe(created.json().share.url);

      const anonymous = await app.inject({
        method: "GET",
        url: `/api/shared-conversations/${token}`,
      });
      expect(anonymous.statusCode).toBe(200);
      expect(anonymous.headers["cache-control"]).toBe("private, no-store");
      expect(anonymous.headers["referrer-policy"]).toBe("no-referrer");
      expect(anonymous.headers["x-robots-tag"]).toBe("noindex, nofollow");
      expect(anonymous.json().snapshot.exchanges).toHaveLength(1);
      expect(JSON.stringify(anonymous.json())).not.toContain("private-user-context");
      expect(JSON.stringify(anonymous.json())).not.toContain("owner-1");

      await seedDiscussion(persistentStore, { id: "discussion-2", exchangeIndex: 2, question: "What should happen next?" });
      const beforeRefresh = await app.inject({ method: "GET", url: `/api/shared-conversations/${token}` });
      expect(beforeRefresh.json().snapshot.exchanges).toHaveLength(1);

      const refreshed = await app.inject({
        method: "PUT",
        url: "/api/conversations/conversation-1/share",
        headers: OWNER_HEADERS,
      });
      expect(refreshed.statusCode).toBe(200);
      expect(refreshed.json().share.url).toBe(created.json().share.url);
      const afterRefresh = await app.inject({ method: "GET", url: `/api/shared-conversations/${token}` });
      expect(afterRefresh.json().snapshot.exchanges).toHaveLength(2);

      const revoked = await app.inject({
        method: "DELETE",
        url: "/api/conversations/conversation-1/share",
        headers: OWNER_HEADERS,
      });
      expect(revoked.statusCode).toBe(200);
      expect((await app.inject({ method: "GET", url: `/api/shared-conversations/${token}` })).statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });

  it("requires login and rejects running chats", async () => {
    const persistentStore = new MemoryStore();
    await seedConversation(persistentStore, "running");
    const app = await createApp(persistentStore);

    try {
      const guest = await app.inject({ method: "POST", url: "/api/conversations/conversation-1/share" });
      expect(guest.statusCode).toBe(401);

      const running = await app.inject({
        method: "POST",
        url: "/api/conversations/conversation-1/share",
        headers: OWNER_HEADERS,
      });
      expect(running.statusCode).toBe(409);
      expect(running.json()).toMatchObject({ code: "CONVERSATION_RUNNING" });
    } finally {
      await app.close();
    }
  });
});

async function createApp(persistentStore) {
  return buildApp({
    store: new MemoryStore(),
    orchestrator: {},
    persistentStore,
    persistentOrchestrator: {},
    authService: {
      resolveRequestAuth: async (request) => {
        const id = request.headers["x-test-user"];
        return id ? { id } : null;
      },
    },
  });
}

async function seedConversation(store, status = "completed") {
  await store.createConversation({
    id: "conversation-1",
    userId: "owner-1",
    mode: "regular",
    title: "Architecture review",
    baseContext: "private-user-context",
    memory: "private-memory",
    contextTokens: 0,
    createdAt: "2026-07-11T10:00:00.000Z",
    updatedAt: "2026-07-11T10:10:00.000Z",
  });
  await seedDiscussion(store, { id: "discussion-1", exchangeIndex: 1, question: "How should sharing work?", status });
}

async function seedDiscussion(store, { id, exchangeIndex, question, status = "completed" }) {
  await store.createDiscussion({
    id,
    userId: "owner-1",
    conversationId: "conversation-1",
    exchangeIndex,
    question,
    context: "private-user-context",
    mode: "regular",
    models: ["openai/gpt-4.1-mini"],
    tools: { internet: false },
    rounds: 1,
    status,
    completionReason: status === "completed" ? "round_limit_reached" : null,
    endedAtRound: status === "completed" ? 1 : null,
    createdAt: `2026-07-11T10:0${exchangeIndex}:00.000Z`,
    updatedAt: `2026-07-11T10:0${exchangeIndex}:00.000Z`,
  });
  await store.addTurn({
    id: `turn-${exchangeIndex}`,
    discussionId: id,
    model: "openai/gpt-4.1-mini",
    alias: "GPT 4.1 Mini",
    round: 0,
    phase: "independent",
    status: "completed",
    content: "Use a frozen capability link.",
    payload: { text: "Use a frozen capability link.", internal: "private-tool-data" },
    latencyMs: 25,
    error: null,
    createdAt: `2026-07-11T10:0${exchangeIndex}:10.000Z`,
  });
  await store.saveBrief(id, "completed", { outcome: "Use a frozen capability link." });
}
