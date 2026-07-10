import { describe, expect, it } from "vitest";
import { buildOrganizerMessages, buildRegularOrganizerMessages } from "../prompts/organizer.js";
import { OrganizerService, validateBriefSources } from "./organizer.js";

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
