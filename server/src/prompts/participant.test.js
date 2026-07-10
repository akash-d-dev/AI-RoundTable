import { describe, expect, it } from "vitest";
import {
  buildCritiqueMessages,
  buildRegularDebateMessages,
  buildRegularRoundZeroMessages,
  buildRoundZeroMessages,
  isRefrainResponse,
} from "./participant.js";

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
    expect(messages[0].content).not.toContain("[[REFRAIN]]");
    expect(messages[0].content).toContain("substantive opening position");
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
    expect(messages[0].content).toContain("[[REFRAIN]]");
  });

  it("recognizes only a standalone refrain token, case-insensitively", () => {
    expect(isRefrainResponse("  [[refrain]]\n")).toBe(true);
    expect(isRefrainResponse("I choose [[REFRAIN]] for now.")).toBe(false);
    expect(isRefrainResponse("REFRAIN")).toBe(false);
  });
});

describe("auditable participant prompts", () => {
  it("keeps round zero mandatory and enables temporary refrain in critique rounds", () => {
    const opening = buildRoundZeroMessages({ question: "Choose.", context: "", alias: "Atlas" });
    const critique = buildCritiqueMessages({
      question: "Choose.",
      context: "",
      alias: "Atlas",
      round: 1,
      remainingRounds: 1,
      ownTurns: [],
      peerTurns: [],
    });

    expect(opening[0].content).not.toContain("[[REFRAIN]]");
    expect(opening[0].content).toContain("substantive opening position");
    expect(critique[0].content).toContain("[[REFRAIN]]");
    expect(critique[0].content).toContain("reconsider speaking in every later round");
  });
});
