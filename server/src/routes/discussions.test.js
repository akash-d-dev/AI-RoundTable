import { describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { MemoryStore } from "../db/memory-store.js";
import { DiscussionOrchestrator } from "../services/discussion-orchestrator.js";
import { MeshGateway } from "../services/mesh-client.js";

describe("discussion routes", () => {
  it("creates a discussion and completes with a source-checked brief", async () => {
    const store = new MemoryStore();
    const meshGateway = new MeshGateway({ fake: true });
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway, retentionHours: 24 });
    const app = await buildApp({ store, orchestrator });

    const createResponse = await app.inject({
      method: "POST",
      url: "/api/discussions",
      payload: {
        question: "Which MVP direction should our hackathon team choose for the auditable AI room?",
        context: "Judges care about uniqueness, polish, completeness, and real-world utility.",
        models: ["openai/gpt-4o-mini", "anthropic/claude-haiku-4.5", "google/gemini-2.5-flash"],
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
    expect(snapshot.brief.payload.agreements.length).toBeGreaterThan(0);
    expect(snapshot.brief.payload.invalidItems).toHaveLength(0);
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
