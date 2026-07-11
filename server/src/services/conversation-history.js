import { shortModelName } from "../../../shared/model-labels.js";

export function buildConversationHistory({ memory, exchanges, compactedThroughExchange = 0 }) {
  const boundary = Math.max(compactedThroughExchange, inferLegacyCompactionBoundary(memory));
  const recent = exchanges
    .filter((exchange) => isTerminalExchange(exchange) && (exchange.discussion.exchangeIndex ?? 0) > boundary)
    .map(formatExchange)
    .join("\n\n");
  return [memory, recent].filter(Boolean).join("\n\n");
}

export function buildExchangeContext({ baseContext, memory, exchanges, compactedThroughExchange = 0 }) {
  const history = buildConversationHistory({ memory, exchanges, compactedThroughExchange });
  return [
    baseContext ? `Persistent user background:\n${baseContext}` : "",
    history ? `Prior conversation memory:\n${history}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function inferLegacyCompactionBoundary(memory = "") {
  let boundary = 0;
  for (const match of String(memory).matchAll(/(?:^|\n)Exchange (\d+):/g)) {
    boundary = Math.max(boundary, Number(match[1]));
  }
  return boundary;
}

export function formatExchange(exchange) {
  const { discussion, turns } = exchange;
  const messages = turns
    .filter(isSpokenTurn)
    .map((turn) => `${shortModelName(turn.model)}: ${formatTurn(turn)}`)
    .filter(Boolean);
  return [`Exchange ${discussion.exchangeIndex}:`, `User: ${discussion.question}`, ...messages].join("\n");
}

export function isTerminalExchange(exchange) {
  return ["completed", "cancelled"].includes(exchange.discussion.status);
}

function formatTurn(turn) {
  if (turn.payload?.text) return turn.payload.text;
  return [
    turn.payload?.position || turn.content,
    turn.payload?.claims?.length ? `Claims: ${turn.payload.claims.map((claim) => claim.text).join("; ")}` : "",
    turn.payload?.assumptions?.length ? `Assumptions: ${turn.payload.assumptions.join("; ")}` : "",
    turn.payload?.risks?.length ? `Risks: ${turn.payload.risks.join("; ")}` : "",
    turn.payload?.openQuestions?.length ? `Open questions: ${turn.payload.openQuestions.join("; ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function isSpokenTurn(turn) {
  return turn.status === "completed" && !turn.payload?.refrained;
}
