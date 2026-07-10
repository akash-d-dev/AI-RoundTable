import { describe, expect, it } from "vitest";
import { DEFAULT_MODELS } from "../../../shared/contracts.js";
import { config } from "../config.js";
import { MemoryStore } from "../db/memory-store.js";
import { DiscussionOrchestrator } from "./discussion-orchestrator.js";
import { MeshGateway } from "./mesh-client.js";

const live = process.env.LIVE_MESH_COMPARE_ROUNDS === "true";
const roundCount = 3;

describe.skipIf(!live)("live Mesh Compare rounds", () => {
  it("returns every selected model for three consecutive Compare requests", async () => {
    expect(config.meshApiKey, "MESHAPI_API_KEY is required for this opt-in live test.").toBeTruthy();
    const mesh = new MeshGateway({ fake: false });
    const priorRounds = [];

    for (let round = 0; round < roundCount; round += 1) {
      const rows = await mesh.compareInitial({
        models: DEFAULT_MODELS,
        mode: "regular",
        messages: [
          {
            role: "system",
            content: "Reply in one short sentence. Do not use markdown.",
          },
          {
            role: "user",
            content: buildRoundPrompt(round, priorRounds),
          },
        ],
      });
      const summary = rows.map((row) => ({
        model: row.model,
        ok: !row.error && row.content.trim().length > 0,
        error: row.error ?? null,
        latencyMs: row.latencyMs,
        responseCharacters: row.content.length,
      }));
      console.log(`Mesh Compare round ${round}:`, summary);

      expect(summary, `Compare round ${round} returned failed model rows.`).toEqual(
        DEFAULT_MODELS.map((model) => expect.objectContaining({ model, ok: true, error: null })),
      );
      priorRounds.push(
        rows.map((row) => `${row.model}: ${row.content.slice(0, 300)}`).join("\n"),
      );
    }

  }, 180_000);

  it("confirms normal chat completion remains balance-gated", async () => {
    expect(config.meshApiKey, "MESHAPI_API_KEY is required for this opt-in live test.").toBeTruthy();
    const mesh = new MeshGateway({ fake: false });
    let directError = null;
    try {
      await mesh.completeText({
        model: DEFAULT_MODELS[0],
        mode: "regular",
        messages: [{ role: "user", content: "Reply with exactly: direct completion works" }],
      });
    } catch (error) {
      directError = error;
    }
    console.log("Direct completion control:", {
      model: DEFAULT_MODELS[0],
      status: directError?.status ?? null,
      errorCode: directError?.errorCode ?? null,
    });
    expect(directError).toMatchObject({
      status: 402,
      errorCode: "spend_limit_exceeded",
    });
  }, 180_000);

  it("completes a full Regular exchange in Compare diagnostic mode", async () => {
    expect(config.meshApiKey, "MESHAPI_API_KEY is required for this opt-in live test.").toBeTruthy();
    const store = new MemoryStore();
    const meshGateway = new MeshGateway({ fake: false, compareOnly: true });
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway, retentionHours: 1 });
    const discussion = await orchestrator.create({
      question: "Recommend one programming language for an experienced Node.js developer to learn next.",
      context: "Keep every response concise.",
      mode: "regular",
      models: ["openai/gpt-4o-mini", "amazon/nova-micro-v1"],
      rounds: 1,
      tools: { internet: false },
    });
    const snapshot = await waitForTerminalSnapshot(store, discussion.id);
    console.log("Full Compare diagnostic exchange:", {
      status: snapshot.discussion.status,
      completedTurns: snapshot.turns.filter((turn) => turn.status === "completed").length,
      failedTurns: snapshot.turns.filter((turn) => turn.status === "failed").length,
      hasBrief: Boolean(snapshot.brief?.payload?.outcome),
    });

    expect(snapshot.discussion.status).toBe("completed");
    expect(snapshot.turns).toHaveLength(4);
    expect(snapshot.turns.every((turn) => turn.status === "completed")).toBe(true);
    expect(snapshot.brief?.payload?.outcome).toBeTruthy();
  }, 180_000);
});

function buildRoundPrompt(round, priorRounds) {
  if (round === 0) {
    return "Recommend one programming language for an experienced Node.js developer to learn next.";
  }
  return [
    `This is debate round ${round}.`,
    "React to the earlier model replies and give one concise revised recommendation.",
    priorRounds.at(-1),
  ].join("\n\n");
}

async function waitForTerminalSnapshot(store, discussionId) {
  const deadline = Date.now() + 170_000;
  while (Date.now() < deadline) {
    const snapshot = await store.snapshot(discussionId);
    if (["completed", "failed", "cancelled"].includes(snapshot?.discussion?.status)) return snapshot;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Timed out waiting for the Compare diagnostic exchange.");
}
