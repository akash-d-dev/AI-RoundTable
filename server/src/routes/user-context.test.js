import { describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { MemoryStore } from "../db/memory-store.js";

const noopOrchestrator = {};

function createUserContextStore() {
  const users = new Map([
    ["user-1", { id: "user-1", regularContext: "Regular bio", auditableContext: "Audit bio" }],
  ]);
  return {
    async getUser(id) {
      return users.get(id) ?? null;
    },
    async updateUserContext(id, mode, context) {
      const current = users.get(id) ?? { id, regularContext: "", auditableContext: "" };
      const next = {
        ...current,
        ...(mode === "auditable" ? { auditableContext: context } : { regularContext: context }),
      };
      users.set(id, next);
      return next;
    },
  };
}

function appWithUserContext(store = createUserContextStore()) {
  return buildApp({
    store: new MemoryStore(),
    orchestrator: noopOrchestrator,
    persistentStore: store,
    authService: {
      resolveRequestAuth: async (request) => (request.headers["x-test-user"] ? { id: request.headers["x-test-user"] } : null),
    },
  });
}

describe("user context routes", () => {
  it("requires login", async () => {
    const app = await appWithUserContext();
    try {
      const response = await app.inject({ method: "GET", url: "/api/user/context" });
      expect(response.statusCode).toBe(401);
      expect(response.json()).toMatchObject({ code: "LOGIN_REQUIRED" });
    } finally {
      await app.close();
    }
  });

  it("loads and saves separate regular and auditable context", async () => {
    const app = await appWithUserContext();
    try {
      const initial = await app.inject({
        method: "GET",
        url: "/api/user/context",
        headers: { "x-test-user": "user-1" },
      });
      expect(initial.json()).toEqual({ regular: "Regular bio", auditable: "Audit bio" });

      const saved = await app.inject({
        method: "PUT",
        url: "/api/user/context",
        headers: { "x-test-user": "user-1" },
        payload: { mode: "auditable", context: "Auditable work context" },
      });

      expect(saved.statusCode).toBe(200);
      expect(saved.json()).toEqual({ regular: "Regular bio", auditable: "Auditable work context" });
    } finally {
      await app.close();
    }
  });

  it("validates mode and context length", async () => {
    const app = await appWithUserContext();
    try {
      const badMode = await app.inject({
        method: "PUT",
        url: "/api/user/context",
        headers: { "x-test-user": "user-1" },
        payload: { mode: "other", context: "Bad mode" },
      });
      expect(badMode.statusCode).toBe(400);

      const tooLong = await app.inject({
        method: "PUT",
        url: "/api/user/context",
        headers: { "x-test-user": "user-1" },
        payload: { mode: "regular", context: "x".repeat(16001) },
      });
      expect(tooLong.statusCode).toBe(400);
    } finally {
      await app.close();
    }
  });
});
