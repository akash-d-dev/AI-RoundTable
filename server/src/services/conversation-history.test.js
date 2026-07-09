import { describe, expect, it } from "vitest";
import { buildConversationHistory, updateConversationMemory } from "./conversation-history.js";

describe("conversation history", () => {
  it("keeps prior model identities and only the two newest exchanges", () => {
    const history = buildConversationHistory({
      memory: "Older decision: favor a focused MVP.",
      exchanges: [
        exchange(1, "old question", "openai/gpt-4o-mini", "Old answer."),
        exchange(2, "second question", "amazon/nova-micro-v1", "Second answer."),
        exchange(3, "latest question", "mistral/mistral-large-3-675b-instruct", "Latest answer."),
      ],
    });

    expect(history).toContain("Older decision: favor a focused MVP.");
    expect(history).toContain("mistral/mistral-large-3-675b-instruct: Latest answer.");
    expect(history).toContain("amazon/nova-micro-v1: Second answer.");
    expect(history).not.toContain("Old answer.");
  });

  it("caps rolling memory while retaining the newest exchange", () => {
    const memory = updateConversationMemory({
      memory: "x".repeat(4_000),
      discussion: { exchangeIndex: 4, question: "What should we do next?" },
      turns: [{ model: "openai/gpt-4o-mini", status: "completed", payload: { text: "Use the recent evidence." } }],
      brief: null,
    });

    expect(memory.length).toBeLessThanOrEqual(4_000);
    expect(memory).toContain("What should we do next?");
  });
});

function exchange(exchangeIndex, question, model, text) {
  return {
    discussion: { exchangeIndex, question, status: "completed" },
    turns: [{ model, status: "completed", payload: { text } }],
  };
}
