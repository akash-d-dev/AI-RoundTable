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
    const context = "Persistent user background:\nThe user is a backend engineer.";
    const regular = buildRegularOrganizerMessages({ question: "Choose.", context, turns: [turn] });
    const auditable = buildOrganizerMessages({ question: "Choose.", context, turns: [turn] });

    expect(regular[1].content).toContain("GPT 4o Mini (round 0)");
    expect(auditable[1].content).toContain('"model":"GPT 4o Mini"');
    expect(regular[1].content).not.toContain("openai/gpt-4o-mini");
    expect(auditable[1].content).not.toContain("Atlas");
    expect(regular[0].content).toContain("AI Council recorder and synthesizer");
    expect(regular[0].content).toContain("Never output a bare URL");
    expect(regular[0].content).toContain("transcript is the only source of truth");
    expect(regular[0].content).toContain("State the answer as the council's conclusion");
    expect(regular[0].content).toContain("**Council conclusion** and **Discussion summary**");
    expect(regular[0].content).toContain("shortest complete response");
    expect(regular[1].content).not.toContain("background_memory");
    expect(regular[1].content).not.toContain("backend engineer");
    expect(regular[1].content.indexOf("council_question")).toBeLessThan(regular[1].content.indexOf("debate_transcript"));
    expect(regular[1].content).toContain("Produce a faithful final council synthesis");
    expect(auditable[0].content).toContain("council turns are the only source of truth");
    expect(auditable[0].content).toContain("descriptive Markdown link");
    const auditableInput = JSON.parse(auditable[1].content);
    expect(auditableInput).not.toHaveProperty("backgroundMemory");
    expect(auditableInput).not.toHaveProperty("context");
    expect(auditableInput.question).toBe("Choose.");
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

  it("resolves claim IDs and provider-shortened claim IDs back to source turns", () => {
    const brief = {
      outcome: "Summary",
      agreements: [{
        title: "Shared conclusion",
        text: "Policy timing mattered.",
        sourceTurnIds: ["mistral_large_r3_claim1", "openai_gpt_4_1_mini_r3_claim1"],
      }],
      disagreements: [],
      tradeOffs: [],
      assumptions: [],
      unresolvedQuestions: [],
      opinionChanges: [],
      invalidItems: [],
    };
    const turns = [
      { id: "turn-mistral", payload: { claims: [{ id: "mistral_mistral_large_r3_claim1" }] } },
      { id: "turn-openai", payload: { claims: [{ id: "openai_gpt_4_1_mini_r3_claim1" }] } },
    ];

    const result = validateBriefSources(brief, turns);

    expect(result.agreements[0].sourceTurnIds).toEqual(["turn-mistral", "turn-openai"]);
    expect(result.invalidItems).toEqual([]);
  });
});

describe("fallbackBriefFromTurns", () => {
  it("keeps internal errors private and preserves source-linked audit details", () => {
    const brief = fallbackBriefFromTurns({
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
        {
          id: "turn-c",
          model: "openai/gpt-4o-mini",
          round: 2,
          createdAt: "2026-01-01T00:02:00.000Z",
          payload: { position: "Same view", assumptions: ["Current assumption"] },
          content: "Same view",
        },
      ],
    });

    expect(brief.outcome).toBe("An error occurred while generating the auditable summary. Completed model responses remain available above.");
    expect(brief.generationStatus).toBe("fallback");
    expect(brief.assumptions).toEqual([
      { title: "Assumption from GPT 4o Mini", text: "Old assumption", sourceTurnIds: ["turn-a"] },
      { title: "Assumption from GPT 4o Mini", text: "Current assumption", sourceTurnIds: ["turn-b", "turn-c"] },
    ]);
    expect(brief.unresolvedQuestions).toEqual([{ title: "Open question from GPT 4o Mini", text: "What is the budget?", sourceTurnIds: ["turn-b"] }]);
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

  it("rejects an empty summary so the orchestrator can retry", async () => {
    const organizer = new OrganizerService({ completeText: async () => "   " });

    await expect(organizer.createBrief({
      discussion: { mode: "regular", question: "Which option?", context: "" },
      turns: [],
    })).rejects.toThrow("Organizer returned an empty summary");
  });
});

describe("OrganizerService auditable mode", () => {
  const discussion = {
    mode: "auditable",
    question: "Which option wins?",
    context: "",
    tools: { internet: true },
  };
  const turns = [{
    id: "turn-a",
    model: "openai/gpt-4o-mini",
    round: 0,
    phase: "independent",
    status: "completed",
    payload: { position: "Choose A." },
    content: "Choose A.",
  }];

  it("rejects invalid organizer JSON so the orchestrator can use its source-linked fallback", async () => {
    const organizer = new OrganizerService({ completeJson: async () => "not valid JSON" });

    await expect(organizer.createBrief({ discussion, turns })).rejects.toThrow("Organizer returned invalid JSON");
  });

  it("summarizes completed turns without running another Internet search", async () => {
    const completeJson = async () => JSON.stringify({
      outcome: "Choose A.",
      agreements: [{ title: "Choice", text: "A wins.", sourceTurnIds: ["turn-a"] }],
      disagreements: [],
      tradeOffs: [],
      assumptions: [],
      unresolvedQuestions: [],
      opinionChanges: [],
    });
    const toolCallingService = {
      stream: async () => {
        throw new Error("Organizer must not search again.");
      },
    };
    const organizer = new OrganizerService({ completeJson }, toolCallingService);

    await expect(organizer.createBrief({ discussion, turns })).resolves.toMatchObject({ outcome: "Choose A." });
  });

  it("drops organizer items with empty citations without discarding the whole brief", async () => {
    const organizer = new OrganizerService({
      completeJson: async () => JSON.stringify({
        outcome: "Choose A.",
        agreements: [{ title: "Choice", text: "A wins.", sourceTurnIds: ["turn-a"] }],
        disagreements: [],
        tradeOffs: [],
        assumptions: [],
        unresolvedQuestions: [{ title: "Missing", text: "Unsupported question", sourceTurnIds: [] }],
        opinionChanges: [],
      }),
    });

    await expect(organizer.createBrief({ discussion, turns })).resolves.toMatchObject({
      outcome: "Choose A.",
      agreements: [{ sourceTurnIds: ["turn-a"] }],
      unresolvedQuestions: [],
    });
  });
});
