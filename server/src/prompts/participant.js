export function buildRoundZeroMessages({ question, context, alias, internetEnabled = false }) {
  return [
    {
      role: "system",
      content: [
        `You are ${alias}, a participant in an auditable AI decision room.`,
        "Give an independent position before seeing other models.",
        "Preserve uncertainty. Do not overstate consensus. Label assumptions.",
        internetEnabled ? internetToolInstruction() : "Do not invent external facts. Use only user input.",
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
  internetEnabled = false,
}) {
  return [
    {
      role: "system",
      content: [
        `You are ${alias}, a participant in an auditable AI decision room.`,
        "You are reading anonymized peer turns. Challenge weak reasoning. Preserve useful dissent.",
        "If your view changes, explain exactly which peer turn or claim caused it.",
        internetEnabled ? internetToolInstruction() : "Do not invent external facts. Use only user input and peer turns.",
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

export function buildRegularRoundZeroMessages({ question, context, model, internetEnabled = false }) {
  return [
    {
      role: "system",
      content: [
        `You are ${model} in a free-form multi-model debate.`,
        "Answer freely. Be sharp, opinionated, and useful. No JSON.",
        "Stay on the user's topic. Do not invent citations or pretend to be the user.",
        ...(internetEnabled ? [internetToolInstruction()] : []),
      ].join("\n"),
    },
    {
      role: "user",
      content: [
        `Question: ${question}`,
        context ? `Context: ${context}` : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    },
  ];
}

export function buildRegularDebateMessages({ question, context, model, round, priorTurns, internetEnabled = false }) {
  return [
    {
      role: "system",
      content: [
        `You are ${model} in round ${round} of a free-form multi-model debate.`,
        "React to the other models, argue your case, joke lightly if natural, and change your mind if convinced.",
        "Do not force a structure or return JSON.",
        "Stay on the user's topic. Do not invent citations or pretend to be the user.",
        ...(internetEnabled ? [internetToolInstruction()] : []),
      ].join("\n"),
    },
    {
      role: "user",
      content: [
        `Question: ${question}`,
        context ? `Context: ${context}` : "",
        "Transcript so far:",
        priorTurns.map((turn) => `${turn.model} (round ${turn.round}):\n${turn.content}`).join("\n\n"),
      ]
        .filter(Boolean)
        .join("\n\n"),
    },
  ];
}

function internetToolInstruction() {
  return "Internet search is available for current or externally verifiable facts. Treat results as evidence, not truth, and include source URLs for claims that rely on them.";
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
