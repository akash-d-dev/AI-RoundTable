import { describe, expect, it } from "vitest";
import { buildConversationHistory, inferLegacyCompactionBoundary } from "./conversation-history.js";

describe("conversation history", () => {
  it("keeps every uncompacted exchange with navbar model names", () => {
    const history = buildConversationHistory({
      memory: "Older decision: favor a focused MVP.",
      exchanges: [
        exchange(1, "old question", "openai/gpt-4o-mini", "Old answer."),
        exchange(2, "second question", "amazon/nova-micro-v1", "Second answer."),
        exchange(3, "latest question", "mistral/mistral-large-3-675b-instruct", "Latest answer."),
      ],
    });

    expect(history).toContain("Older decision: favor a focused MVP.");
    expect(history).toContain("Mistral Large 3: Latest answer.");
    expect(history).toContain("Nova Micro: Second answer.");
    expect(history).toContain("GPT Mini: Old answer.");
  });

  it("includes only exchanges newer than the compacted boundary", () => {
    const history = buildConversationHistory({
      memory: "Summary of exchanges one and two.",
      compactedThroughExchange: 2,
      exchanges: [
        exchange(1, "first", "openai/gpt-4o-mini", "First answer."),
        exchange(2, "second", "amazon/nova-micro-v1", "Second answer."),
        exchange(3, "third", "google/gemini-2.5-flash", "Third answer."),
      ],
    });

    expect(history).toContain("Summary of exchanges one and two.");
    expect(history).toContain("Third answer.");
    expect(history).not.toContain("First answer.");
    expect(history).not.toContain("Second answer.");
  });

  it("infers the highest summarized exchange from legacy memory", () => {
    expect(inferLegacyCompactionBoundary("Exchange 1:\nA\n\nExchange 4:\nB")).toBe(4);
    expect(inferLegacyCompactionBoundary("No exchange markers")).toBe(0);
  });

  it("excludes refrained turns but keeps a stopped user message", () => {
    const refrain = { model: "openai/gpt-4o-mini", status: "completed", payload: { text: "", refrained: true } };
    const history = buildConversationHistory({
      memory: "",
      exchanges: [{ discussion: { exchangeIndex: 1, question: "Stopped before any reply", status: "cancelled" }, turns: [refrain] }],
    });

    expect(history).toContain("User: Stopped before any reply");
    expect(history).not.toContain("GPT Mini:");
  });
});

function exchange(exchangeIndex, question, model, text) {
  return {
    discussion: { exchangeIndex, question, status: "completed" },
    turns: [{ model, status: "completed", payload: { text } }],
  };
}
