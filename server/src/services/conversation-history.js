import { PROMPT_LIMITS } from "../../../shared/contracts.js";

export function buildConversationHistory({ memory, exchanges }) {
  const recent = exchanges
    .filter((exchange) => ["completed", "cancelled"].includes(exchange.discussion.status))
    .slice(-2)
    .reverse()
    .map(formatExchange)
    .join("\n\n");
  const history = [memory, recent].filter(Boolean).join("\n\n");
  return truncate(history, PROMPT_LIMITS.conversationHistory);
}

export function buildExchangeContext({ baseContext, memory, exchanges }) {
  const history = buildConversationHistory({ memory, exchanges });
  return [
    baseContext ? `User context:\n${baseContext}` : "",
    history ? `Conversation history:\n${history}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function updateConversationMemory({ memory, discussion, turns, brief }) {
  const outcome = brief?.payload?.outcome;
  const fallback = turns
    .filter(isSpokenTurn)
    .map((turn) => `${turn.model}: ${formatTurn(turn)}`)
    .filter(Boolean)
    .join("\n");
  const entry = [
    `Exchange ${discussion.exchangeIndex}: ${discussion.question}`,
    outcome || fallback,
  ]
    .filter(Boolean)
    .join("\n");
  return truncate([memory, entry].filter(Boolean).join("\n\n"), PROMPT_LIMITS.conversationMemory);
}

function formatExchange(exchange) {
  const { discussion, turns } = exchange;
  const messages = turns
    .filter(isSpokenTurn)
    .map((turn) => `${turn.model}: ${formatTurn(turn)}`)
    .filter(Boolean);
  return [`Exchange ${discussion.exchangeIndex}`, `User: ${discussion.question}`, ...messages].join("\n");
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

function truncate(text, maxLength) {
  if (text.length <= maxLength) return text;
  const marker = "[Earlier history trimmed]\n";
  return `${marker}${text.slice(-(maxLength - marker.length))}`;
}
