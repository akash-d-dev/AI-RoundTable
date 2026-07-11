import { describe, expect, it } from "vitest";
import {
  buildCritiqueMessages,
  buildRegularDebateMessages,
  buildRegularRoundZeroMessages,
  buildRoundZeroMessages,
  isRegularRefrainResponse,
  isRefrainResponse,
  participantResponseFormat,
} from "./participant.js";

describe("regular participant prompts", () => {
  it("asks for free prose without the auditable claim schema", () => {
    const messages = buildRegularRoundZeroMessages({
      question: "Which launch strategy should our team choose?",
      context: "We have one week.",
      model: "openai/gpt-4o-mini",
      participantCount: 3,
    });

    expect(messages[0].content).toContain("one of 3 participants");
    expect(messages[0].content).toContain("not directly to the user");
    expect(messages[0].content).toContain("shortest complete response");
    expect(messages[0].content).toContain("No JSON");
    expect(messages[1].content).not.toContain("requiredShape");
    expect(messages[1].content).not.toContain("claims");
    expect(messages[1].content).toContain("<background_memory>\nWe have one week.\n</background_memory>");
    expect(messages[1].content.indexOf("background_memory")).toBeLessThan(messages[1].content.indexOf("Question:"));
    expect(messages[0].content).not.toContain("[[REFRAIN]]");
    expect(messages[0].content).toContain("substantive opening position");
    expect(messages[0].content).toContain("descriptive Markdown link");
    expect(messages[0].content).toContain("Never output a bare URL");
    expect(messages[0].content).not.toContain("under 700 words");
  });

  it("includes prior debate turns with navbar model names", () => {
    const messages = buildRegularDebateMessages({
      question: "Which launch strategy should our team choose?",
      context: "",
      model: "mistral/mistral-large-3-675b-instruct",
      participantCount: 3,
      round: 1,
      remainingRounds: 2,
      priorTurns: [
        {
          model: "openai/gpt-4o-mini",
          round: 0,
          content: "Choose a narrow workflow.",
        },
      ],
    });

    expect(messages[1].content).toContain("GPT 4o Mini (round 0)");
    expect(messages[1].content).not.toContain("openai/gpt-4o-mini");
    expect(messages[1].content).toContain("Choose a narrow workflow.");
    expect(messages[1].content).not.toContain("turnId");
    expect(messages[0].content).toContain("[[REFRAIN]]");
    expect(messages[0].content).toContain("Address peers by their displayed model names");
    expect(messages[0].content).toContain("ask pointed questions");
    expect(messages[0].content).toContain("Answer direct questions addressed to you");
    expect(messages[0].content).toContain("acknowledge material agreements");
    expect(messages[0].content).toContain("everyone can refrain next round if consensus holds");
    expect(messages[0].content).toContain("If every model refrains in the same round");
    expect(messages[0].content).toContain("skips only this turn");
    expect(messages[0].content).not.toContain("under 700 words");
  });

  it("keeps auditable refrain parsing strict", () => {
    expect(isRefrainResponse("  [[refrain]]\n")).toBe(true);
    expect(isRefrainResponse("[[REFRAIN]]\nReason")).toBe(false);
    expect(isRefrainResponse("I choose [[REFRAIN]] for now.")).toBe(false);
    expect(isRefrainResponse("REFRAIN")).toBe(false);
  });

  it("recognizes a regular refrain token at the start and tolerates trailing provider text", () => {
    expect(isRegularRefrainResponse("  [[refrain]]\n")).toBe(true);
    expect(isRegularRefrainResponse("[[REFRAIN]]\n\n(Note: consensus reached.)")).toBe(true);
    expect(isRegularRefrainResponse("[[REFRAIN]] trailing explanation")).toBe(true);
    expect(isRegularRefrainResponse("I suggest [[REFRAIN]] next round.")).toBe(false);
    expect(isRegularRefrainResponse("[[REFRAIN]]later")).toBe(false);
    expect(isRegularRefrainResponse("REFRAIN")).toBe(false);
  });

  it("uses navbar model names for auditable peer turns", () => {
    const messages = buildCritiqueMessages({
      question: "Choose.",
      context: "",
      alias: "GPT 4o Mini",
      participantCount: 2,
      round: 1,
      remainingRounds: 1,
      ownTurns: [],
      peerTurns: [{ id: "turn-1", model: "google/gemini-2.5-flash", alias: "Beacon", round: 0, content: "Choose B." }],
    });

    expect(messages[1].content).toContain('"model":"Gemini 2.5 Flash"');
    expect(messages[1].content).not.toContain("Beacon");
    expect(messages[1].content).not.toContain("google/gemini-2.5-flash");
  });
});

describe("auditable participant prompts", () => {
  it("keeps round zero mandatory and enables temporary refrain in critique rounds", () => {
    const opening = buildRoundZeroMessages({ question: "Choose.", context: "", alias: "Atlas", participantCount: 2 });
    const critique = buildCritiqueMessages({
      question: "Choose.",
      context: "Persistent user background:\nThe user is a backend engineer.",
      alias: "Atlas",
      participantCount: 2,
      round: 1,
      remainingRounds: 1,
      ownTurns: [],
      peerTurns: [],
    });

    expect(opening[0].content).not.toContain("[[REFRAIN]]");
    expect(opening[0].content).toContain("substantive opening position");
    expect(opening[0].content).toContain("Test any factual premise");
    expect(opening[0].content).toContain("not directly to the user");
    expect(critique[0].content).toContain("refrained=true");
    expect(critique[0].content).toContain("Reconsider speaking in every later round");
    expect(critique[0].content).toContain("Answer questions addressed to you");
    expect(critique[0].content).toContain("Acknowledge material agreements");
    expect(critique[0].content).toContain("Do not repeat an unchanged position");
    expect(critique[0].content).toContain("If every model refrains in the same round");
    expect(critique[0].content).toContain("Test shared factual premises");
    expect(critique[0].content).toContain("Do not summarize the memory");
    expect(critique[0].content).toContain("Keep irrelevant structured fields empty");
    expect(opening[0].content).toContain("[CaixaBank Research](https://example.com)");
    expect(critique[0].content).toContain("Never output a bare URL");
    const critiqueInput = JSON.parse(critique[1].content);
    expect(critiqueInput.backgroundMemory).toContain("backend engineer");
    expect(critiqueInput).not.toHaveProperty("context");
    expect(critiqueInput.question).toBe("Choose.");
  });

  it("exports a strict JSON Schema response format with every wire field required", () => {
    expect(participantResponseFormat).toMatchObject({
      type: "json_schema",
      json_schema: {
        name: "auditable_participant_turn",
        strict: true,
        schema: { type: "object", additionalProperties: false },
      },
    });
    expect(participantResponseFormat.json_schema.schema.required).toEqual(expect.arrayContaining([
      "refrained",
      "position",
      "claims",
      "changedPosition",
    ]));
  });
});
