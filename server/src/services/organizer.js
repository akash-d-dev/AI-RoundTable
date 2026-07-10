import { briefSchema } from "../../../shared/contracts.js";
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
