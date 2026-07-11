import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import { MemoryStore } from "../db/memory-store.js";
import { DiscussionOrchestrator } from "../services/discussion-orchestrator.js";
import { GuestAccessService } from "../services/guest-access.js";
import { MeshGateway } from "../services/mesh-client.js";

const GUEST_IP = "198.51.100.27";
const GUEST_HEADERS = { "x-real-ip": GUEST_IP };
const USER_ONE_HEADERS = { "x-test-user": "user-one", "x-real-ip": GUEST_IP };
const USER_TWO_HEADERS = { "x-test-user": "user-two", "x-real-ip": GUEST_IP };

const THREE_MODELS = [
  "openai/gpt-4.1-mini",
  "xai/grok-4.1-fast-non-reasoning",
  "amazon/nova-micro-v1",
];

const TWO_MODELS = THREE_MODELS.slice(0, 2);

describe("access, guest quota, and saved conversation routes", () => {
  it("reports Regular-only access and an unused Mesh-hit allowance to guests", async () => {
    const harness = await createHarness();

    try {
      const response = await harness.app.inject({
        method: "GET",
        url: "/api/access",
        headers: GUEST_HEADERS,
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        authenticated: false,
        allowedModes: ["regular"],
        tools: { internet: false },
        quota: { limit: 10, used: 0, remaining: 10, unit: "mesh_hits" },
      });
    } finally {
      await harness.app.close();
    }
  });

  it("charges ten hits for a three-model, two-round guest chat and rejects the next run", async () => {
    const harness = await createHarness();

    try {
      const first = await harness.app.inject({
        method: "POST",
        url: "/api/conversations/start",
        headers: GUEST_HEADERS,
        payload: startPayload({
          question: "Which focused product direction should this guest validate first?",
          models: THREE_MODELS,
          rounds: 2,
        }),
      });

      expect(first.statusCode).toBe(201);
      expect(first.json().quota).toEqual({
        limit: 10,
        used: 10,
        remaining: 0,
        required: 10,
        unit: "mesh_hits",
      });

      const second = await harness.app.inject({
        method: "POST",
        url: "/api/conversations/start",
        headers: GUEST_HEADERS,
        payload: startPayload({
          question: "Can this guest start another full council run?",
          models: THREE_MODELS,
          rounds: 2,
        }),
      });

      expect(second.statusCode).toBe(429);
      expect(second.json()).toMatchObject({
        code: "GUEST_MESH_QUOTA_EXCEEDED",
        limit: 10,
        used: 10,
        remaining: 0,
        required: 10,
        loginRequired: true,
      });

      const access = await harness.app.inject({
        method: "GET",
        url: "/api/access",
        headers: GUEST_HEADERS,
      });
      expect(access.json().quota).toMatchObject({ used: 10, remaining: 0 });

      await waitForDiscussion(harness.app, first.json().discussion.id, GUEST_HEADERS);
    } finally {
      await harness.app.close();
    }
  });

  it("requires login for guest Auditable and Internet runs while authenticated runs bypass quota", async () => {
    const harness = await createHarness();

    try {
      const auditableGuest = await harness.app.inject({
        method: "POST",
        url: "/api/conversations/start",
        headers: GUEST_HEADERS,
        payload: startPayload({ mode: "auditable" }),
      });
      expect(auditableGuest.statusCode).toBe(401);
      expect(auditableGuest.json()).toEqual({
        error: "Login required.",
        code: "LOGIN_REQUIRED",
        loginUrl: "/api/auth/google",
      });

      const internetGuest = await harness.app.inject({
        method: "POST",
        url: "/api/conversations/start",
        headers: GUEST_HEADERS,
        payload: startPayload({ tools: { internet: true } }),
      });
      expect(internetGuest.statusCode).toBe(401);
      expect(internetGuest.json()).toMatchObject({ code: "LOGIN_REQUIRED" });

      const signedInAccess = await harness.app.inject({
        method: "GET",
        url: "/api/access",
        headers: USER_ONE_HEADERS,
      });
      expect(signedInAccess.json()).toEqual({
        authenticated: true,
        allowedModes: ["regular", "auditable"],
        tools: { internet: true },
        quota: null,
      });

      const signedInRun = await harness.app.inject({
        method: "POST",
        url: "/api/conversations/start",
        headers: USER_ONE_HEADERS,
        payload: startPayload({ mode: "auditable", tools: { internet: true } }),
      });
      expect(signedInRun.statusCode).toBe(201);
      expect(signedInRun.json()).toMatchObject({
        discussion: {
          userId: "user-one",
          mode: "auditable",
          tools: { internet: true },
        },
        quota: null,
      });

      const guestAccess = await harness.app.inject({
        method: "GET",
        url: "/api/access",
        headers: GUEST_HEADERS,
      });
      expect(guestAccess.json().quota).toMatchObject({ used: 0, remaining: 10 });

      await waitForDiscussion(harness.app, signedInRun.json().discussion.id, USER_ONE_HEADERS);
    } finally {
      await harness.app.close();
    }
  });

  it("lists only the owner's non-empty chats with stable pagination, mode filtering, titles, and deletion", async () => {
    const harness = await createHarness();

    try {
      const empty = await harness.app.inject({
        method: "POST",
        url: "/api/conversations",
        headers: USER_ONE_HEADERS,
        payload: { mode: "regular", context: "This row must stay out of history." },
      });
      expect(empty.statusCode).toBe(201);
      const emptyId = empty.json().conversation.id;

      const first = await startSavedChat(harness.app, USER_ONE_HEADERS, {
        mode: "regular",
        question: "First saved Regular chat",
      });
      const second = await startSavedChat(harness.app, USER_ONE_HEADERS, {
        mode: "auditable",
        question: "Second saved Auditable chat",
      });
      const longQuestion = `Newest saved Regular chat ${"with a deliberately long title ".repeat(4)}`;
      const third = await startSavedChat(harness.app, USER_ONE_HEADERS, {
        mode: "regular",
        question: longQuestion,
      });

      await Promise.all([
        waitForDiscussion(harness.app, first.discussionId, USER_ONE_HEADERS),
        waitForDiscussion(harness.app, second.discussionId, USER_ONE_HEADERS),
        waitForDiscussion(harness.app, third.discussionId, USER_ONE_HEADERS),
      ]);

      // Fix timestamps after asynchronous orchestration so pagination ordering is deterministic.
      setConversationUpdatedAt(harness.savedStore, first.conversationId, "2026-01-01T00:00:01.000Z");
      setConversationUpdatedAt(harness.savedStore, second.conversationId, "2026-01-01T00:00:02.000Z");
      setConversationUpdatedAt(harness.savedStore, third.conversationId, "2026-01-01T00:00:03.000Z");
      setConversationUpdatedAt(harness.savedStore, emptyId, "2026-01-01T00:00:04.000Z");

      const pageOne = await harness.app.inject({
        method: "GET",
        url: "/api/conversations?limit=2",
        headers: USER_ONE_HEADERS,
      });
      expect(pageOne.statusCode).toBe(200);
      expect(pageOne.json().items.map(({ id }) => id)).toEqual([third.conversationId, second.conversationId]);
      expect(pageOne.json().nextCursor).toEqual(expect.any(String));
      expect(pageOne.json().items.find(({ id }) => id === third.conversationId)).toMatchObject({
        mode: "regular",
        exchangeCount: 1,
        latestStatus: "completed",
      });
      expect(pageOne.json().items[0].title).toHaveLength(80);
      expect(pageOne.json().items[0].title.endsWith("…")).toBe(true);

      const pageTwo = await harness.app.inject({
        method: "GET",
        url: `/api/conversations?limit=2&cursor=${encodeURIComponent(pageOne.json().nextCursor)}`,
        headers: USER_ONE_HEADERS,
      });
      expect(pageTwo.statusCode).toBe(200);
      expect(pageTwo.json()).toEqual({
        items: [
          expect.objectContaining({
            id: first.conversationId,
            title: "First saved Regular chat",
            mode: "regular",
            exchangeCount: 1,
            latestStatus: "completed",
          }),
        ],
        nextCursor: null,
      });
      expect([...pageOne.json().items, ...pageTwo.json().items].some(({ id }) => id === emptyId)).toBe(false);

      const regularOnly = await harness.app.inject({
        method: "GET",
        url: "/api/conversations?mode=regular",
        headers: USER_ONE_HEADERS,
      });
      expect(regularOnly.json().items.map(({ id }) => id)).toEqual([third.conversationId, first.conversationId]);

      const otherHistory = await harness.app.inject({
        method: "GET",
        url: "/api/conversations",
        headers: USER_TWO_HEADERS,
      });
      expect(otherHistory.json()).toEqual({ items: [], nextCursor: null });

      const otherRead = await harness.app.inject({
        method: "GET",
        url: `/api/conversations/${third.conversationId}`,
        headers: USER_TWO_HEADERS,
      });
      expect(otherRead.statusCode).toBe(404);

      const otherDelete = await harness.app.inject({
        method: "DELETE",
        url: `/api/conversations/${third.conversationId}`,
        headers: USER_TWO_HEADERS,
      });
      expect(otherDelete.statusCode).toBe(404);

      const ownerDelete = await harness.app.inject({
        method: "DELETE",
        url: `/api/conversations/${third.conversationId}`,
        headers: USER_ONE_HEADERS,
      });
      expect(ownerDelete.statusCode).toBe(200);
      expect(ownerDelete.json()).toEqual({ ok: true });
      expect(await harness.savedStore.getConversation(third.conversationId)).toBeNull();
    } finally {
      await harness.app.close();
    }
  });

  it("refunds guest quota and removes the empty chat when first-exchange scheduling fails", async () => {
    const harness = await createHarness();
    vi.spyOn(harness.guestOrchestrator, "createExchange").mockRejectedValueOnce(
      new Error("forced pre-scheduling failure"),
    );

    try {
      const response = await harness.app.inject({
        method: "POST",
        url: "/api/conversations/start",
        headers: GUEST_HEADERS,
        payload: startPayload({ models: THREE_MODELS, rounds: 2 }),
      });

      expect(response.statusCode).toBe(500);
      expect(response.json()).toMatchObject({ error: "An error occurred while processing the request." });
      expect(harness.guestStore.conversations.size).toBe(0);
      expect(harness.guestStore.discussions.size).toBe(0);

      const access = await harness.app.inject({
        method: "GET",
        url: "/api/access",
        headers: GUEST_HEADERS,
      });
      expect(access.json().quota).toEqual({
        limit: 10,
        used: 0,
        remaining: 10,
        unit: "mesh_hits",
      });
    } finally {
      await harness.app.close();
    }
  });
});

async function createHarness() {
  const guestStore = new MemoryStore();
  const savedStore = new MemoryStore();
  const meshGateway = new MeshGateway({ fake: true });
  const guestOrchestrator = new DiscussionOrchestrator({
    store: guestStore,
    meshGateway,
    retentionHours: 24,
  });
  const savedOrchestrator = new DiscussionOrchestrator({
    store: savedStore,
    meshGateway,
    retentionHours: 24,
  });
  const guestAccessService = new GuestAccessService({
    repository: guestStore,
    limit: 10,
    ipHashSecret: "integration-test-guest-ip-secret",
    clientIpSource: "railway",
  });
  const authService = {
    resolveRequestAuth: async (request) => {
      const userId = request.headers["x-test-user"];
      return typeof userId === "string" && userId ? { id: userId, name: userId } : null;
    },
  };
  const app = await buildApp({
    store: guestStore,
    orchestrator: guestOrchestrator,
    persistentStore: savedStore,
    persistentOrchestrator: savedOrchestrator,
    guestAccessService,
    authService,
  });

  return { app, guestStore, savedStore, guestOrchestrator };
}

function startPayload(overrides = {}) {
  return {
    mode: "regular",
    question: "Which product direction should the council recommend?",
    context: "Keep the recommendation practical.",
    models: TWO_MODELS,
    rounds: 1,
    tools: { internet: false },
    ...overrides,
  };
}

async function startSavedChat(app, headers, overrides) {
  const response = await app.inject({
    method: "POST",
    url: "/api/conversations/start",
    headers,
    payload: startPayload(overrides),
  });
  expect(response.statusCode).toBe(201);
  return {
    conversationId: response.json().discussion.conversationId,
    discussionId: response.json().discussion.id,
  };
}

async function waitForDiscussion(app, id, headers, attempts = 80) {
  for (let index = 0; index < attempts; index += 1) {
    const response = await app.inject({
      method: "GET",
      url: `/api/discussions/${id}`,
      headers,
    });
    const body = response.json();
    if (response.statusCode === 200 && body.discussion?.status === "completed") return body;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Timed out waiting for discussion ${id}`);
}

function setConversationUpdatedAt(store, id, updatedAt) {
  store.conversations.set(id, { ...store.conversations.get(id), updatedAt });
}
