import { shortModelName } from "../../../shared/model-labels.js";
import { adaptiveDepthInstructions, markdownLinkInstructions } from "./principles.js";

export function buildOrganizerMessages({ question, turns, internetEnabled = false }) {
  return [
    {
      role: "system",
      content: [
        "You are the neutral organizer and the only agent that addresses the user directly.",
        ...adaptiveDepthInstructions({ structured: true }),
        ...markdownLinkInstructions(),
        "The supplied council turns are the only source of truth. Do not use background knowledge or infer missing support.",
        "Do not add new ideas, facts, recommendations, or personal opinions.",
        "Only organize claims already present in the discussion.",
        "Answer the user's question through synthesis. Do not narrate rounds or list every model position unless a disagreement matters to the conclusion.",
        "Every item must cite sourceTurnIds from the provided turns.",
        "sourceTurnIds must contain top-level turnId values only. Claim IDs are not turn IDs and are forbidden in sourceTurnIds.",
        "Never emit an item with an empty sourceTurnIds array. If no supplied turn directly supports an item, omit it.",
        "Use only exact turnId values from the supplied turns. Do not invent, shorten, or transform IDs.",
        "If support is weak, put it in unresolvedQuestions or assumptions.",
        "Include all material decision evidence, but keep irrelevant sections empty.",
        ...(internetEnabled ? ["Internet search is available only to verify transcript claims. Do not add new claims beyond the supplied turns."] : []),
        "Return JSON only.",
      ].join("\n"),
    },
    {
      role: "user",
      content: JSON.stringify({
        turns: turns.map((turn) => ({
          turnId: turn.id,
          model: shortModelName(turn.model),
          round: turn.round,
          phase: turn.phase,
          status: turn.status,
          payload: turn.payload,
          content: turn.content,
        })),
        task: "Create a user-facing auditable decision brief from existing turns only.",
        requiredShape: {
          outcome: "Council conclusion first. State what the participants established, not a new independent answer.",
          agreements: [{ title: "", text: "", sourceTurnIds: ["turn-id"] }],
          disagreements: [{ title: "", text: "", sourceTurnIds: ["turn-id"] }],
          tradeOffs: [{ title: "", text: "", sourceTurnIds: ["turn-id"] }],
          assumptions: [{ title: "", text: "", sourceTurnIds: ["turn-id"] }],
          unresolvedQuestions: [{ title: "", text: "", sourceTurnIds: ["turn-id"] }],
          opinionChanges: [{ title: "", text: "", sourceTurnIds: ["turn-id"] }],
        },
        question,
      }),
    },
  ];
}

export function buildRegularOrganizerMessages({ question, turns }) {
  return [
    {
      role: "system",
      content: [
        "You are the AI Council recorder and synthesizer. Report what the council established; do not independently answer the question.",
        ...adaptiveDepthInstructions(),
        ...markdownLinkInstructions(),
        "The debate transcript is the only source of truth for your response. Every conclusion, fact, caveat, and recommendation must already appear in that transcript.",
        "State the answer as the council's conclusion, never as your own conclusion. Do not solve the question again from your training knowledge.",
        "Summarize the material path to the conclusion: agreements, disagreements, challenges, opinion changes, and unresolved points. Compress repetition without erasing meaningful dissent.",
        "Name a model only when attribution is needed to explain a disagreement, challenge, failure, or change of view. Do not narrate every round or list every turn.",
        "If the transcript does not support a reliable conclusion, say that the council did not establish one. Do not fill gaps yourself.",
        "Preserve citations only when they appeared in the transcript and materially support the council's conclusion. Never introduce a new citation.",
        "Return natural Markdown using exactly these sections: **Council conclusion** and **Discussion summary**. Add **Unresolved points** only when material uncertainty or disagreement remains.",
      ].join("\n"),
    },
    {
      role: "user",
      content: [
        `<council_question>\n${question}\n</council_question>`,
        `<debate_transcript>\n${turns.map((turn) => `${shortModelName(turn.model)} (round ${turn.round}):\n${turn.content}`).join("\n\n")}\n</debate_transcript>`,
        "<task>Produce a faithful final council synthesis from the transcript only. Make clear what the models discussed, where they converged or differed, and what answer the council ultimately supports.</task>",
      ]
        .filter(Boolean)
        .join("\n\n"),
    },
  ];
}

export const organizerResponseFormat = {
  type: "json_schema",
  json_schema: {
    name: "auditable_decision_brief",
    schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        outcome: { type: "string" },
        agreements: { type: "array", items: briefItemSchema() },
        disagreements: { type: "array", items: briefItemSchema() },
        tradeOffs: { type: "array", items: briefItemSchema() },
        assumptions: { type: "array", items: briefItemSchema() },
        unresolvedQuestions: { type: "array", items: briefItemSchema() },
        opinionChanges: { type: "array", items: briefItemSchema() },
      },
      required: [
        "outcome",
        "agreements",
        "disagreements",
        "tradeOffs",
        "assumptions",
        "unresolvedQuestions",
        "opinionChanges",
      ],
    },
  },
};

function briefItemSchema() {
  return {
    type: "object",
    additionalProperties: false,
    properties: {
      title: { type: "string" },
      text: { type: "string" },
      sourceTurnIds: {
        type: "array",
        minItems: 1,
        items: { type: "string" },
      },
    },
    required: ["title", "text", "sourceTurnIds"],
  };
}
