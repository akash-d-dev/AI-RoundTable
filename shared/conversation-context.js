import { PROMPT_LIMITS } from "./contracts.js";
import { shortModelName } from "./model-labels.js";

export function appendDiscussionToContext(context, snapshot) {
  const transcript = buildTranscript(snapshot);
  if (!transcript) return context;

  const separator = context ? "\n\n" : "";
  const availableContextLength = PROMPT_LIMITS.context - transcript.length - separator.length;
  if (availableContextLength <= 0) return truncate(transcript, PROMPT_LIMITS.context);

  return `${truncate(context, availableContextLength)}${separator}${transcript}`;
}

function buildTranscript(snapshot) {
  const question = snapshot?.discussion?.question?.trim();
  const turns = (snapshot?.turns ?? [])
    .filter((turn) => turn.status === "completed" && !turn.payload?.refrained)
    .map((turn) => {
      const text = formatTurn(turn);
      return text?.trim() ? `${shortModelName(turn.model)}: ${text.trim()}` : "";
    })
    .filter(Boolean);

  if (!question && !turns.length) return "";
  return ["Previous conversation:", question ? `User: ${question}` : "", ...turns].filter(Boolean).join("\n\n");
}

function formatTurn(turn) {
  if (turn.payload?.text) return turn.payload.text;
  if (!turn.payload) return turn.content;

  return [
    turn.payload.position,
    ...formatList("Claims", turn.payload.claims?.map((claim) => claim.text)),
    ...formatList("Assumptions", turn.payload.assumptions),
    ...formatList("Uncertainties", turn.payload.uncertainties),
    ...formatList("Risks", turn.payload.risks),
    ...formatList("Open questions", turn.payload.openQuestions),
    turn.payload.strongestDisagreement && `Disagreement: ${turn.payload.strongestDisagreement}`,
    turn.payload.retainedDissent && `Dissent: ${turn.payload.retainedDissent}`,
    turn.payload.newInsight && `New insight: ${turn.payload.newInsight}`,
    turn.payload.changeReason && `Position change: ${turn.payload.changeReason}`,
  ]
    .filter(Boolean)
    .join("\n");
}

function formatList(label, items = []) {
  return items.length ? [`${label}: ${items.join("; ")}`] : [];
}

function truncate(value, maxLength) {
  if (value.length <= maxLength) return value;
  const marker = "[Earlier context trimmed]\n";
  return `${marker}${value.slice(-(maxLength - marker.length))}`;
}
