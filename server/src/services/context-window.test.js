import { describe, expect, it, vi } from "vitest";
import { MemoryStore } from "../db/memory-store.js";
import {
  assertPromptFits,
  calculateContextTokens,
  ContextCompactionService,
  estimateTokens,
  projectedExchangeTokens,
} from "./context-window.js";

describe("context token estimation", () => {
  it("handles empty, ASCII, Unicode, structured messages, and large values", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("abcdef")).toBe(6);
    expect(estimateTokens("你好世界")).toBeGreaterThan(4);
    expect(estimateTokens([{ role: "user", content: "hello" }])).toBeGreaterThan(10);
    expect(estimateTokens("x".repeat(300_000))).toBe(100_004);
  });

  it("projects model rounds and rejects prompts beyond the hard safety limit", () => {
    expect(projectedExchangeTokens({
      currentTokens: 10_000,
      question: "Choose.",
      models: ["a", "b"],
      rounds: 2,
      mode: "regular",
    })).toBeGreaterThan(17_000);
    expect(() => assertPromptFits([{ role: "user", content: "x".repeat(280_000) }], "regular"))
      .toThrow("exceed the 100k context window");
  });

  it("counts every uncompacted exchange without character truncation", () => {
    const conversation = baseConversation();
    const exchanges = [exchange(1, "a".repeat(20_000)), exchange(2, "b".repeat(20_000)), exchange(3, "c".repeat(20_000))];

    expect(calculateContextTokens(conversation, exchanges)).toBeGreaterThan(20_000);
  });
});

describe("ContextCompactionService", () => {
  it("manual compaction summarizes old exchanges and preserves two recent raw exchanges", async () => {
    const store = await seededStore(["First answer", "Second answer", "Third answer"]);
    const meshGateway = { completeText: vi.fn().mockResolvedValue("Goals:\nKeep the important decision.") };
    const service = new ContextCompactionService({ store, meshGateway, organizerModel: "summary-model" });

    const result = await service.compact("chat-1", { force: true });
    const snapshot = await store.conversationSnapshot("chat-1");

    expect(result).toMatchObject({
      memory: "Goals:\nKeep the important decision.",
      compactedThroughExchange: 1,
      compactionCount: 1,
      contextUsage: { limitTokens: 100_000, estimated: true },
    });
    expect(snapshot.exchanges).toHaveLength(3);
    expect(snapshot.conversation.contextUsage.canCompact).toBe(true);
    expect(meshGateway.completeText).toHaveBeenCalledWith(expect.objectContaining({ model: "summary-model" }));
  });

  it("carries the previous summary forward without resending already compacted exchanges", async () => {
    const store = await seededStore(["First secret", "Second detail", "Third detail"]);
    const meshGateway = { completeText: vi.fn().mockResolvedValueOnce("Summary one").mockResolvedValueOnce("Summary two") };
    const service = new ContextCompactionService({ store, meshGateway, organizerModel: "summary-model" });
    await service.compact("chat-1", { force: true });
    await addExchange(store, 4, "Fourth detail");

    await service.compact("chat-1", { force: true });

    const secondPrompt = meshGateway.completeText.mock.calls[1][0].messages[1].content;
    expect(secondPrompt).toContain("Existing summary:\nSummary one");
    expect(secondPrompt).toContain("Second detail");
    expect(secondPrompt).not.toContain("First secret");
    expect((await store.getConversation("chat-1"))).toMatchObject({ compactedThroughExchange: 2, compactionCount: 2 });
  });

  it("automatically compacts above 80k estimated tokens to below 50k", async () => {
    const store = await seededStore([
      "a".repeat(82_000),
      "b".repeat(82_000),
      "c".repeat(82_000),
    ]);
    const service = new ContextCompactionService({
      store,
      meshGateway: { completeText: vi.fn().mockResolvedValue("Compact summary") },
      organizerModel: "summary-model",
    });

    const before = await service.refresh("chat-1");
    const after = await service.maybeCompact("chat-1");

    expect(before.contextUsage.usedTokens).toBeGreaterThanOrEqual(80_000);
    expect(after.contextUsage.usedTokens).toBeLessThanOrEqual(50_000);
    expect(after.compactedThroughExchange).toBe(2);
  });

  it("preserves memory and stores a warning when summarization fails", async () => {
    const store = await seededStore(["First", "Second"]);
    const service = new ContextCompactionService({
      store,
      meshGateway: { completeText: vi.fn().mockRejectedValue(new Error("Summarizer unavailable")) },
      organizerModel: "summary-model",
    });

    await expect(service.compact("chat-1", { force: true })).rejects.toThrow("Summarizer unavailable");

    expect(await store.getConversation("chat-1")).toMatchObject({
      memory: "",
      compactedThroughExchange: 0,
      contextStatus: "warning",
      contextWarning: "Summarizer unavailable",
    });
  });
});

function baseConversation() {
  return {
    id: "chat-1",
    userId: "user-1",
    mode: "regular",
    baseContext: "",
    memory: "",
    compactedThroughExchange: 0,
    contextTokens: 0,
    compactedAt: null,
    compactionCount: 0,
    contextStatus: "ready",
    contextWarning: null,
    createdAt: "2026-07-11T00:00:00.000Z",
    updatedAt: "2026-07-11T00:00:00.000Z",
    expiresAt: null,
  };
}

function exchange(index, text) {
  return {
    discussion: {
      id: `discussion-${index}`,
      conversationId: "chat-1",
      exchangeIndex: index,
      question: `Question ${index}`,
      status: "completed",
    },
    turns: [{ model: "openai/gpt-4o-mini", status: "completed", payload: { text } }],
    brief: null,
  };
}

async function seededStore(texts) {
  const store = new MemoryStore();
  await store.createConversation(baseConversation());
  for (const [position, text] of texts.entries()) await addExchange(store, position + 1, text);
  return store;
}

async function addExchange(store, index, text) {
  const row = exchange(index, text);
  await store.createDiscussion({
    ...row.discussion,
    userId: "user-1",
    context: "",
    mode: "regular",
    models: ["openai/gpt-4o-mini", "google/gemini-2.5-flash"],
    tools: { internet: false },
    rounds: 1,
    completionReason: "round_limit_reached",
    endedAtRound: 1,
    error: null,
    createdAt: `2026-07-11T00:00:0${index}.000Z`,
    updatedAt: `2026-07-11T00:00:0${index}.000Z`,
    expiresAt: null,
  });
  await store.addTurn({
    id: `turn-${index}`,
    discussionId: row.discussion.id,
    model: "openai/gpt-4o-mini",
    alias: "Atlas",
    round: 0,
    phase: "independent",
    status: "completed",
    content: text,
    payload: { text },
    latencyMs: 1,
    error: null,
    createdAt: `2026-07-11T00:00:0${index}.000Z`,
  });
}
