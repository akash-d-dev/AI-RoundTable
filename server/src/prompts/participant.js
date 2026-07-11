import { z } from "zod";
import { auditableParticipantWireSchema } from "../../../shared/contracts.js";
import { shortModelName } from "../../../shared/model-labels.js";
import {
  adaptiveDepthInstructions,
  backgroundMemoryInstructions,
  debateParticipantInstructions,
  formatBackgroundMemory,
} from "./principles.js";

export function buildRoundZeroMessages({ question, context, alias, participantCount, internetEnabled = false }) {
  return [
    {
      role: "system",
      content: [
        `You are ${alias}, ${participantRole(participantCount)} in an auditable AI decision room.`,
        ...debateParticipantInstructions({ opening: true }),
        ...backgroundMemoryInstructions(),
        ...adaptiveDepthInstructions({ structured: true }),
        "Give an independent position before seeing other models.",
        "You must provide a substantive opening position; skipping this opening turn is not allowed.",
        "Set refrained to false in this mandatory opening round.",
        "Preserve uncertainty. Do not overstate consensus. Label assumptions.",
        "Test any factual premise that materially affects the answer instead of automatically accepting it.",
        internetEnabled ? internetToolInstruction() : "Do not invent external facts. Use only the current question and directly relevant background memory.",
        "Return JSON only. No markdown.",
      ].join("\n"),
    },
    {
      role: "user",
      content: JSON.stringify({
        backgroundMemory: context,
        task: "Present an initial independent position to the debate room.",
        requiredShape: participantShapeDescription(),
        question,
      }),
    },
  ];
}

export function buildCritiqueMessages({
  question,
  context,
  alias,
  participantCount,
  round,
  remainingRounds,
  ownTurns,
  peerTurns,
  internetEnabled = false,
}) {
  return [
    {
      role: "system",
      content: [
        `You are ${alias}, ${participantRole(participantCount)} in an auditable AI decision room.`,
        ...debateParticipantInstructions(),
        ...backgroundMemoryInstructions(),
        ...adaptiveDepthInstructions({ structured: true }),
        "You are reading peer turns. Challenge weak reasoning and preserve useful dissent.",
        "Answer questions addressed to you. Challenge specific claims using their claim IDs or turn IDs. Ask focused questions only when an answer could change the conclusion.",
        "Acknowledge material agreements. Do not repeat an unchanged position; use the structured fields to record only meaningful deltas.",
        "If your view changes, explain exactly which peer turn or claim caused it.",
        "Test shared factual premises, especially when agreement may come from copying the same unsupported assumption.",
        refrainInstruction(),
        internetEnabled ? internetToolInstruction() : "Do not invent external facts. Use only the current question, directly relevant background memory, and peer turns.",
        "Always return the required JSON object. No markdown.",
      ].join("\n"),
    },
    {
      role: "user",
      content: JSON.stringify({
        backgroundMemory: context,
        round,
        remainingRounds,
        ownTurns: ownTurns.map(publicTurn),
        peerTurns: peerTurns.map(publicTurn),
        task: "Engage the peer arguments and revise or defend your position.",
        requiredShape: participantShapeDescription(),
        question,
      }),
    },
  ];
}

export function buildRegularRoundZeroMessages({ question, context, model, participantCount, internetEnabled = false }) {
  return [
    {
      role: "system",
      content: [
        `You are ${model}, ${participantRole(participantCount)} in a free-form multi-model debate.`,
        ...debateParticipantInstructions({ opening: true }),
        ...backgroundMemoryInstructions(),
        ...adaptiveDepthInstructions(),
        "Use natural prose. Be sharp, opinionated, and useful. No JSON.",
        "You must provide a substantive opening position; skipping this opening turn is not allowed.",
        "Stay on the user's topic. Do not invent citations or pretend to be the user.",
        ...(internetEnabled ? [internetToolInstruction()] : []),
      ].join("\n"),
    },
    {
      role: "user",
      content: [
        formatBackgroundMemory(context),
        `Question: ${question}`,
      ]
        .filter(Boolean)
        .join("\n\n"),
    },
  ];
}

export function buildRegularDebateMessages({
  question,
  context,
  model,
  participantCount,
  round,
  remainingRounds,
  priorTurns,
  internetEnabled = false,
}) {
  return [
    {
      role: "system",
      content: [
        `You are ${model}, ${participantRole(participantCount)} in round ${round} of a free-form multi-model debate.`,
        `After this turn, ${remainingRounds} debate round${remainingRounds === 1 ? " remains" : "s remain"}.`,
        ...debateParticipantInstructions(),
        ...backgroundMemoryInstructions(),
        ...adaptiveDepthInstructions(),
        "All participants answer in parallel within a round. Respond to the earlier-round transcript; peers can answer questions you ask in the next round.",
        "Answer direct questions addressed to you. Challenge specific disagreements, ask focused questions that could change the outcome, and acknowledge material agreements.",
        "If your view changes, name the peer argument that changed it. Do not repeat or merely summarize an unchanged position.",
        remainingRounds > 0
          ? "If the room appears aligned and nothing material remains, you may tell peers that everyone can refrain next round if consensus holds."
          : "This is the last scheduled debate round, so resolve any remaining useful question or disagreement now.",
        regularRefrainInstruction(),
        "Do not force a structure or return JSON.",
        "Stay on the user's topic. Do not invent citations or pretend to be the user.",
        ...(internetEnabled ? [internetToolInstruction()] : []),
      ].join("\n"),
    },
    {
      role: "user",
      content: [
        formatBackgroundMemory(context),
        `<debate_transcript>\n${priorTurns.map(formatRegularTurn).join("\n\n")}\n</debate_transcript>`,
        `Question: ${question}`,
      ]
        .filter(Boolean)
        .join("\n\n"),
    },
  ];
}

export const REFRAIN_TOKEN = "[[REFRAIN]]";

const { $schema: _schemaVersion, ...participantJsonSchema } = z.toJSONSchema(auditableParticipantWireSchema);

export const participantResponseFormat = {
  type: "json_schema",
  json_schema: {
    name: "auditable_participant_turn",
    strict: true,
    schema: participantJsonSchema,
  },
};

export function isRefrainResponse(content) {
  return typeof content === "string" && content.trim().toUpperCase() === REFRAIN_TOKEN;
}

export function isRegularRefrainResponse(content) {
  if (typeof content !== "string") return false;
  const candidate = content.trimStart();
  if (!candidate.toUpperCase().startsWith(REFRAIN_TOKEN)) return false;
  const suffix = candidate.slice(REFRAIN_TOKEN.length);
  return suffix === "" || /^\s/.test(suffix);
}

function refrainInstruction() {
  return [
    "Refrain only when no useful disagreement, unanswered question, new evidence, refinement, or correction remains. Return the required JSON object with refrained=true, every string empty, every array empty, and changedPosition=false.",
    "If every model refrains in the same round, the council ends immediately.",
    "If any model speaks, your refrain skips only this turn. Reconsider speaking in every later round.",
  ].join("\n");
}

function regularRefrainInstruction() {
  return [
    `Refrain only when you have no useful disagreement, unanswered question, new evidence, refinement, or correction to contribute. To refrain, reply with exactly ${REFRAIN_TOKEN} and nothing else.`,
    "If every model refrains in the same round, the council ends the debate immediately.",
    "If any model speaks, your refrain skips only this turn and you must reconsider participating in the next round.",
  ].join("\n");
}

function formatRegularTurn(turn) {
  const content = turn.payload?.refrained ? "[Refrained from speaking this round]" : turn.content;
  return `${shortModelName(turn.model)} (round ${turn.round}):\n${content}`;
}

function internetToolInstruction() {
  const currentDate = new Date().toISOString().slice(0, 10);
  return `Internet access is active. Current date: ${currentDate}. Use Internet search when current or externally verifiable facts materially affect the debate. For next, latest, current, or upcoming events, search with the current date and require exact entities, dates, times, and primary or official sources. Verify central factual premises before building on them. Never claim that you lack real-time access when search evidence was supplied. Use only relevant results, treat them as evidence rather than truth, and include source URLs in claims that rely on them.`;
}

function publicTurn(turn) {
  return {
    turnId: turn.id,
    model: shortModelName(turn.model),
    round: turn.round,
    refrained: Boolean(turn.payload?.refrained),
    position: turn.payload?.position ?? turn.content,
    claims: turn.payload?.claims ?? [],
    assumptions: turn.payload?.assumptions ?? [],
    uncertainties: turn.payload?.uncertainties ?? [],
    risks: turn.payload?.risks ?? [],
    openQuestions: turn.payload?.openQuestions ?? [],
    challengedClaimIds: turn.payload?.challengedClaimIds ?? [],
    strongestDisagreement: turn.payload?.strongestDisagreement ?? "",
    retainedDissent: turn.payload?.retainedDissent ?? "",
    newInsight: turn.payload?.newInsight ?? "",
    changedPosition: Boolean(turn.payload?.changedPosition),
    changeReason: turn.payload?.changeReason ?? "",
  };
}

function participantShapeDescription() {
  return {
    refrained: false,
    position: "Current debate position stated to peer participants, with only the reasoning needed to make it auditable.",
    claims: [
      {
        id: "short-local-id",
        text: "Atomic, evidence-grounded claim. Keep one idea per claim.",
        confidence: "low | medium | high",
      },
    ],
    assumptions: ["Assumption needed for the position. Use [] when none."],
    uncertainties: ["Meaningful unknown or missing evidence. Use [] when none."],
    risks: ["Risk or failure mode. Use [] when none."],
    openQuestions: ["Question for a peer or unresolved issue that could change the debate. Ask the user only when missing information blocks a sound conclusion. Use [] when none."],
    challengedClaimIds: ["Peer claim IDs or turn IDs challenged this round."],
    strongestDisagreement: "Most important disagreement with peers.",
    retainedDissent: "Dissent you still hold after reading peers.",
    newInsight: "Most useful new insight from peer review.",
    changedPosition: false,
    changeReason: "If changedPosition is true, cite turn IDs and why.",
  };
}

function participantRole(participantCount) {
  return participantCount ? `one of ${participantCount} participants` : "a participant";
}
