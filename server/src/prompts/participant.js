export function buildRoundZeroMessages({ question, context, alias }) {
  return [
    {
      role: "system",
      content: [
        `You are ${alias}, a participant in an auditable AI decision room.`,
        "Give an independent position before seeing other models.",
        "Preserve uncertainty. Do not overstate consensus. Label assumptions.",
        "Return JSON only. No markdown.",
      ].join("\n"),
    },
    {
      role: "user",
      content: JSON.stringify({
        task: "Initial independent answer",
        question,
        context,
        requiredShape: participantShapeDescription(),
      }),
    },
  ];
}

export function buildCritiqueMessages({
  question,
  context,
  alias,
  round,
  remainingRounds,
  ownTurns,
  peerTurns,
}) {
  return [
    {
      role: "system",
      content: [
        `You are ${alias}, a participant in an auditable AI decision room.`,
        "You are reading anonymized peer turns. Challenge weak reasoning. Preserve useful dissent.",
        "If your view changes, explain exactly which peer turn or claim caused it.",
        "Do not invent external facts. Use only user input and peer turns.",
        "Return JSON only. No markdown.",
      ].join("\n"),
    },
    {
      role: "user",
      content: JSON.stringify({
        task: "Critique and revise position",
        round,
        remainingRounds,
        question,
        context,
        ownTurns: ownTurns.map(publicTurn),
        peerTurns: peerTurns.map(publicTurn),
        requiredShape: participantShapeDescription(),
      }),
    },
  ];
}

function publicTurn(turn) {
  return {
    turnId: turn.id,
    alias: turn.alias,
    round: turn.round,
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
    position: "Concise answer or current position.",
    claims: [
      {
        id: "short-local-id",
        text: "Atomic claim. Keep one idea per claim.",
        confidence: "low | medium | high",
      },
    ],
    assumptions: ["Assumption needed for the position."],
    uncertainties: ["Meaningful unknown or missing evidence."],
    risks: ["Risk or failure mode."],
    openQuestions: ["Question user should answer or investigate."],
    challengedClaimIds: ["Peer claim IDs or turn IDs challenged this round."],
    strongestDisagreement: "Most important disagreement with peers.",
    retainedDissent: "Dissent you still hold after reading peers.",
    newInsight: "Most useful new insight from peer review.",
    changedPosition: false,
    changeReason: "If changedPosition is true, cite turn IDs and why.",
  };
}
