import { briefSchema } from "../../../shared/contracts.js";
import { createSourceTurnResolver, resolveBriefItemSources } from "../../../shared/auditable-citations.js";
import { shortModelName } from "../../../shared/model-labels.js";
import { buildOrganizerMessages, buildRegularOrganizerMessages, organizerResponseFormat } from "../prompts/organizer.js";
import { config } from "../config.js";
import { safeJsonParse } from "./json.js";
import { assertPromptFits } from "./context-window.js";

const BRIEF_SECTIONS = [
  "agreements",
  "disagreements",
  "tradeOffs",
  "assumptions",
  "unresolvedQuestions",
  "opinionChanges",
];

export class OrganizerService {
  constructor(meshGateway) {
    this.meshGateway = meshGateway;
  }

  async createBrief({ discussion, turns, signal, onDelta }) {
    if (discussion.mode === "regular") {
      const messages = buildRegularOrganizerMessages({
        question: discussion.question,
        turns,
      });
      assertPromptFits(messages, discussion.mode);
      const outcome = await (this.meshGateway.streamText?.bind(this.meshGateway) ?? this.meshGateway.completeText.bind(this.meshGateway))({
        model: config.organizerModel,
        messages,
        mode: discussion.mode,
        signal,
        onDelta,
      });
      if (!outcome?.trim()) throw new Error("Organizer returned an empty summary.");
      return emptyBrief(outcome.trim());
    }

    const messages = buildOrganizerMessages({
      question: discussion.question,
      turns,
    });
    assertPromptFits(messages, discussion.mode);

    const text = await (this.meshGateway.streamJson?.bind(this.meshGateway) ?? this.meshGateway.completeJson.bind(this.meshGateway))({
      model: config.organizerModel,
      messages,
      responseFormat: organizerResponseFormat,
      signal,
      onDelta,
    });

    const parsed = safeJsonParse(text, null);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Organizer returned invalid JSON.");
    }
    const normalized = briefSchema.parse({
      ...normalizeOrganizerPayload(parsed),
      invalidItems: [],
    });
    if (!normalized.outcome.trim()) {
      throw new Error("Organizer returned a brief without an outcome.");
    }

    return validateBriefSources(normalized, turns);
  }
}

export function validateBriefSources(brief, turns) {
  const resolveSourceTurnId = createSourceTurnResolver(turns);
  const invalidItems = [];
  const next = { ...brief, invalidItems };

  for (const section of BRIEF_SECTIONS) {
    next[section] = brief[section].flatMap((item) => {
      const resolved = resolveBriefItemSources(item, resolveSourceTurnId);
      if (resolved) return [resolved];
      invalidItems.push(item);
      return [];
    });
  }

  return next;
}

export function fallbackBriefFromTurns({ turns }) {
  return {
    outcome: "An error occurred while generating the auditable summary. Completed model responses remain available above.",
    generationStatus: "fallback",
    agreements: [],
    disagreements: [],
    tradeOffs: [],
    assumptions: sourceItems(turns, "assumptions", "Assumption"),
    unresolvedQuestions: sourceItems(turns, "openQuestions", "Open question"),
    opinionChanges: sourceItems(turns, "newInsight", "Model insight"),
    invalidItems: [],
  };
}

export function fallbackRegularBrief(attempts) {
  const attemptLabel = attempts === 2 ? "two attempts" : `${attempts} attempts`;
  return {
    ...emptyBrief(`The final summary could not be generated after ${attemptLabel}. Completed council responses remain available above.`),
    generationStatus: "fallback",
  };
}

function emptyBrief(outcome) {
  return {
    outcome,
    generationStatus: "complete",
    agreements: [],
    disagreements: [],
    tradeOffs: [],
    assumptions: [],
    unresolvedQuestions: [],
    opinionChanges: [],
    invalidItems: [],
  };
}

function normalizeOrganizerPayload(payload) {
  const normalized = { ...payload };
  for (const section of BRIEF_SECTIONS) {
    normalized[section] = Array.isArray(payload[section])
      ? payload[section].filter(isUsableBriefItem)
      : [];
  }
  return normalized;
}

function isUsableBriefItem(item) {
  return Boolean(
    item &&
    typeof item === "object" &&
    typeof item.title === "string" &&
    item.title.trim() &&
    typeof item.text === "string" &&
    item.text.trim() &&
    Array.isArray(item.sourceTurnIds) &&
    item.sourceTurnIds.length &&
    item.sourceTurnIds.every((id) => typeof id === "string" && id.trim()),
  );
}

function sourceItems(turns, field, title) {
  const items = new Map();
  for (const turn of turns) {
    const values = Array.isArray(turn.payload?.[field]) ? turn.payload[field] : [turn.payload?.[field]];
    for (const value of values) {
      if (typeof value !== "string" || !value.trim()) continue;
      const text = value.trim();
      const modelName = shortModelName(turn.model);
      const key = `${modelName}\u0000${text.toLocaleLowerCase()}`;
      const existing = items.get(key);
      if (existing) {
        if (!existing.sourceTurnIds.includes(turn.id)) existing.sourceTurnIds.push(turn.id);
      } else {
        items.set(key, {
          title: `${title} from ${modelName}`,
          text,
          sourceTurnIds: [turn.id],
        });
      }
    }
  }
  return [...items.values()];
}
