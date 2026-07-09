import { describe, expect, it } from "vitest";
import { buildRegularDebateMessages, buildRegularRoundZeroMessages } from "./participant.js";

describe("regular participant prompts", () => {
  it("asks for free prose without the auditable claim schema", () => {
    const messages = buildRegularRoundZeroMessages({
      question: "Which launch strategy should our team choose?",
      context: "We have one week.",
      model: "openai/gpt-4o-mini",
    });

    expect(messages[0].content).toContain("Answer freely");
    expect(messages[0].content).toContain("No JSON");
    expect(messages[1].content).not.toContain("requiredShape");
    expect(messages[1].content).not.toContain("claims");
  });

  it("includes prior debate turns with real model names", () => {
    const messages = buildRegularDebateMessages({
      question: "Which launch strategy should our team choose?",
      context: "",
      model: "mistral/mistral-large-3-675b-instruct",
      round: 1,
      priorTurns: [
        {
          model: "openai/gpt-4o-mini",
          round: 0,
          content: "Choose a narrow workflow.",
        },
      ],
    });

    expect(messages[1].content).toContain("openai/gpt-4o-mini (round 0)");
    expect(messages[1].content).toContain("Choose a narrow workflow.");
    expect(messages[1].content).not.toContain("turnId");
  });
});
