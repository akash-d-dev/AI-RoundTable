import { shortModelName } from "../../../shared/model-labels.js";

export function buildOrganizerMessages({ question, context, turns, internetEnabled = false }) {
  return [
    {
      role: "system",
      content: [
        "You are a neutral organizer, not a decision-making AI.",
        "Do not add new ideas, facts, recommendations, or personal opinions.",
        "Only organize claims already present in the discussion.",
        "Every item must cite sourceTurnIds from the provided turns.",
        "If support is weak, put it in unresolvedQuestions or assumptions.",
        "Include all material decision evidence. Do not omit important detail to be brief, and do not add filler.",
        ...(internetEnabled ? ["Internet search is available only to verify transcript claims. Do not add new claims beyond the supplied turns."] : []),
        "Return JSON only.",
      ].join("\n"),
    },
    {
      role: "user",
      content: JSON.stringify({
        task: "Create an auditable decision brief from existing turns only.",
        question,
        context,
        turns: turns.map((turn) => ({
          turnId: turn.id,
          model: shortModelName(turn.model),
          round: turn.round,
          phase: turn.phase,
          status: turn.status,
          payload: turn.payload,
          content: turn.content,
        })),
        requiredShape: {
          outcome: "Concise neutral synthesis of what the discussion produced.",
          agreements: [{ title: "", text: "", sourceTurnIds: ["turn-id"] }],
          disagreements: [{ title: "", text: "", sourceTurnIds: ["turn-id"] }],
          tradeOffs: [{ title: "", text: "", sourceTurnIds: ["turn-id"] }],
          assumptions: [{ title: "", text: "", sourceTurnIds: ["turn-id"] }],
          unresolvedQuestions: [{ title: "", text: "", sourceTurnIds: ["turn-id"] }],
          opinionChanges: [{ title: "", text: "", sourceTurnIds: ["turn-id"] }],
        },
      }),
    },
  ];
}

export function buildRegularOrganizerMessages({ question, context, turns, internetEnabled = false }) {
  return [
    {
      role: "system",
      content: [
        "Write a short plain-language wrap-up of the debate.",
        "Do not add new ideas, facts, recommendations, or citations.",
        ...(internetEnabled ? ["Internet search is available only to verify transcript claims. Do not add new facts to the wrap-up."] : []),
        "Return one short outcome paragraph only.",
      ].join("\n"),
    },
    {
      role: "user",
      content: [
        `Question: ${question}`,
        context ? `Context: ${context}` : "",
        "Debate transcript:",
        turns.map((turn) => `${shortModelName(turn.model)} (round ${turn.round}):\n${turn.content}`).join("\n\n"),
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
