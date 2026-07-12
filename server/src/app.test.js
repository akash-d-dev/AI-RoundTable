import { describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStore } from "./db/memory-store.js";
import { DiscussionOrchestrator } from "./services/discussion-orchestrator.js";
import { MeshGateway } from "./services/mesh-client.js";

describe("health route", () => {
  it("reports that the server is available without authentication", async () => {
    const store = new MemoryStore();
    const authService = { resolveRequestAuth: vi.fn() };
    const app = await buildApp({
      store,
      orchestrator: new DiscussionOrchestrator({
        store,
        meshGateway: new MeshGateway({ fake: true }),
        retentionHours: 24,
      }),
      authService,
    });

    try {
      const response = await app.inject({ method: "GET", url: "/health" });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ status: "ok" });
      expect(authService.resolveRequestAuth).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });
});
