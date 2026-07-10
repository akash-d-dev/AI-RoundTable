import { describe, expect, it } from "vitest";
import { buildOrganizerMessages, buildRegularOrganizerMessages } from "../prompts/organizer.js";
import { fallbackBriefFromTurns, OrganizerService, validateBriefSources } from "./organizer.js";

describe("organizer prompts", () => {
  const turn = {
    id: "turn-a",
    alias: "Atlas",
    model: "openai/gpt-4o-mini",
    round: 0,
    phase: "independent",
    status: "completed",
    payload: { position: "Choose A." },
    content: "Choose A.",
  };

  it("uses navbar model names in regular and auditable transcripts", () => {
    const regular = buildRegularOrganizerMessages({ question: "Choose.", context: "", turns: [turn] });
    const auditable = buildOrganizerMessages({ question: "Choose.", context: "", turns: [turn] });

    expect(regular[1].content).toContain("GPT Mini (round 0)");
    expect(auditable[1].content).toContain('"model":"GPT Mini"');
    expect(regular[1].content).not.toContain("openai/gpt-4o-mini");
    expect(auditable[1].content).not.toContain("Atlas");
  });
});

describe("validateBriefSources", () => {
  it("moves organizer items with missing turn citations to invalidItems", () => {
    const brief = {
      outcome: "Summary",
      agreements: [
        { title: "Valid", text: "Backed", sourceTurnIds: ["turn-a"] },
        { title: "Invalid", text: "Missing source", sourceTurnIds: ["turn-missing"] },
      ],
      disagreements: [],
      tradeOffs: [],
      assumptions: [],
      unresolvedQuestions: [],
      opinionChanges: [],
      invalidItems: [],
    };

    const result = validateBriefSources(brief, [{ id: "turn-a" }]);

    expect(result.agreements).toHaveLength(1);
    expect(result.agreements[0].title).toBe("Valid");
    expect(result.invalidItems).toHaveLength(1);
    expect(result.invalidItems[0].title).toBe("Invalid");
  });
});

describe("fallbackBriefFromTurns", () => {
  it("keeps latest visible model positions and source-linked audit details", () => {
    const brief = fallbackBriefFromTurns({
      error: "Organizer unavailable",
      turns: [
        {
          id: "turn-a",
          model: "openai/gpt-4o-mini",
          round: 0,
          createdAt: "2026-01-01T00:00:00.000Z",
          payload: { position: "First view", assumptions: ["Old assumption"] },
          content: "First view",
        },
        {
          id: "turn-b",
          model: "openai/gpt-4o-mini",
          round: 1,
          createdAt: "2026-01-01T00:01:00.000Z",
          payload: { position: "Latest view", assumptions: ["Current assumption"], openQuestions: ["What is the budget?"], newInsight: "Consider timing." },
          content: "Latest view",
        },
      ],
    });

    expect(brief.outcome).toContain("GPT Mini: Latest view");
    expect(brief.outcome).not.toContain("openai/gpt-4o-mini");
    expect(brief.assumptions).toEqual([
      { title: "Assumption from GPT Mini", text: "Old assumption", sourceTurnIds: ["turn-a"] },
      { title: "Assumption from GPT Mini", text: "Current assumption", sourceTurnIds: ["turn-b"] },
    ]);
    expect(brief.unresolvedQuestions).toEqual([{ title: "Open question from GPT Mini", text: "What is the budget?", sourceTurnIds: ["turn-b"] }]);
  });
});

describe("OrganizerService regular mode", () => {
  it("uses plain text and skips citation validation", async () => {
    const meshGateway = {
      completeText: async () => "The group favors a narrow, polished launch.",
      completeJson: async () => {
        throw new Error("Auditable JSON should not be requested for regular mode.");
      },
    };
    const organizer = new OrganizerService(meshGateway);

    const brief = await organizer.createBrief({
      discussion: {
        mode: "regular",
        question: "Which launch strategy should our team choose?",
        context: "",
      },
      turns: [
        {
          id: "turn-a",
          model: "openai/gpt-4o-mini",
          round: 0,
          content: "Choose a narrow workflow.",
        },
      ],
    });

    expect(brief.outcome).toBe("The group favors a narrow, polished launch.");
    expect(brief.agreements).toEqual([]);
    expect(brief.invalidItems).toEqual([]);
  });
});
