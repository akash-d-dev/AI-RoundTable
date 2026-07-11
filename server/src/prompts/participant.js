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
        "Preserve uncertainty. Do not overstate consensus. Label assumptions.",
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
        "If your view changes, explain exactly which peer turn or claim caused it.",
        refrainInstruction(),
        internetEnabled ? internetToolInstruction() : "Do not invent external facts. Use only the current question, directly relevant background memory, and peer turns.",
        "Unless refraining, return JSON only. No markdown.",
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
  return `If you have no useful contribution this round, reply with exactly ${REFRAIN_TOKEN} and nothing else. This is temporary; reconsider speaking in every later round.`;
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
  return "Use Internet search only when current or externally verifiable facts materially affect the debate. Use only relevant results, treat them as evidence rather than truth, and include source URLs for claims that rely on them.";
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
  };
}

function participantShapeDescription() {
  return {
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
