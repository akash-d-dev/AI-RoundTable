import { briefSchema } from "../../../shared/contracts.js";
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
  constructor(meshGateway, toolCallingService = null) {
    this.meshGateway = meshGateway;
    this.toolCallingService = toolCallingService;
  }

  async createBrief({ discussion, turns, signal, onToolEvent, onDelta }) {
    const internetEnabled = Boolean(discussion.tools?.internet && this.toolCallingService);
    if (discussion.mode === "regular") {
      const messages = buildRegularOrganizerMessages({
        question: discussion.question,
        context: discussion.context,
        turns,
        internetEnabled,
      });
      assertPromptFits(messages, discussion.mode);
      const outcome = internetEnabled
        ? await (this.toolCallingService.stream?.bind(this.toolCallingService) ?? this.toolCallingService.complete.bind(this.toolCallingService))({
            model: config.organizerModel,
            messages,
            mode: discussion.mode,
            signal,
            onToolEvent,
            onDelta,
          })
        : await (this.meshGateway.streamText?.bind(this.meshGateway) ?? this.meshGateway.completeText.bind(this.meshGateway))({
            model: config.organizerModel,
            messages,
            mode: discussion.mode,
            signal,
            onDelta,
          });
      return emptyBrief(outcome || "The organizer could not produce a debate summary.");
    }

    const messages = buildOrganizerMessages({
      question: discussion.question,
      context: discussion.context,
      turns,
      internetEnabled,
    });
    assertPromptFits(messages, discussion.mode);

    const text = internetEnabled
      ? await (this.toolCallingService.stream?.bind(this.toolCallingService) ?? this.toolCallingService.complete.bind(this.toolCallingService))({
          model: config.organizerModel,
          messages,
          responseFormat: organizerResponseFormat,
          mode: discussion.mode,
          signal,
          onToolEvent,
          onDelta,
        })
      : await (this.meshGateway.streamJson?.bind(this.meshGateway) ?? this.meshGateway.completeJson.bind(this.meshGateway))({
          model: config.organizerModel,
          messages,
          responseFormat: organizerResponseFormat,
          signal,
          onDelta,
        });

    const parsed = safeJsonParse(text, fallbackBrief());
    const normalized = briefSchema.parse({
      ...fallbackBrief(),
      ...parsed,
      invalidItems: [],
    });

    return validateBriefSources(normalized, turns);
  }
}

export function validateBriefSources(brief, turns) {
  const validTurnIds = new Set(turns.map((turn) => turn.id));
  const invalidItems = [];
  const next = { ...brief, invalidItems };

  for (const section of BRIEF_SECTIONS) {
    next[section] = brief[section].filter((item) => {
      const valid = item.sourceTurnIds.every((id) => validTurnIds.has(id));
      if (!valid) invalidItems.push(item);
      return valid;
    });
  }

  return next;
}

export function fallbackBriefFromTurns({ turns, error }) {
  const latestTurns = latestCompletedTurnsByModel(turns);
  const positions = latestTurns
    .map((turn) => `${shortModelName(turn.model)}: ${turn.payload?.position || turn.content}`)
    .filter(Boolean);

  return {
    outcome: [
      `The organizer could not generate its normal brief: ${error}`,
      positions.length ? `Latest completed model positions:\n${positions.join("\n")}` : "No completed model positions were available.",
    ].join("\n\n"),
    agreements: [],
    disagreements: [],
    tradeOffs: [],
    assumptions: sourceItems(turns, "assumptions", "Assumption"),
    unresolvedQuestions: sourceItems(turns, "openQuestions", "Open question"),
    opinionChanges: sourceItems(turns, "newInsight", "Model insight"),
    invalidItems: [],
  };
}

function fallbackBrief() {
  return {
    outcome: "The organizer could not produce a complete structured brief.",
    agreements: [],
    disagreements: [],
    tradeOffs: [],
    assumptions: [],
    unresolvedQuestions: [],
    opinionChanges: [],
    invalidItems: [],
  };
}

function emptyBrief(outcome) {
  return {
    outcome,
    agreements: [],
    disagreements: [],
    tradeOffs: [],
    assumptions: [],
    unresolvedQuestions: [],
    opinionChanges: [],
    invalidItems: [],
  };
}

function latestCompletedTurnsByModel(turns) {
  const latest = new Map();
  for (const turn of turns) {
    const previous = latest.get(turn.model);
    if (!previous || turn.round > previous.round || (turn.round === previous.round && turn.createdAt > previous.createdAt)) {
      latest.set(turn.model, turn);
    }
  }
  return [...latest.values()];
}

function sourceItems(turns, field, title) {
  return turns.flatMap((turn) => {
    const values = Array.isArray(turn.payload?.[field]) ? turn.payload[field] : [turn.payload?.[field]];
    return values
      .filter((value) => typeof value === "string" && value.trim())
      .map((text) => ({
        title: `${title} from ${shortModelName(turn.model)}`,
        text,
        sourceTurnIds: [turn.id],
      }));
  });
}
