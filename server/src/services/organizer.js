import { briefSchema } from "../../../shared/contracts.js";
import { buildOrganizerMessages, buildRegularOrganizerMessages, organizerResponseFormat } from "../prompts/organizer.js";
import { config } from "../config.js";
import { safeJsonParse } from "./json.js";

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

  async createBrief({ discussion, turns, signal }) {
    if (discussion.mode === "regular") {
      const outcome = await this.meshGateway.completeText({
        model: config.organizerModel,
        messages: buildRegularOrganizerMessages({
          question: discussion.question,
          context: discussion.context,
          turns,
        }),
        mode: discussion.mode,
        signal,
      });
      return emptyBrief(outcome || "The organizer could not produce a debate summary.");
    }

    const messages = buildOrganizerMessages({
      question: discussion.question,
      context: discussion.context,
      turns,
    });

    const text = await this.meshGateway.completeJson({
      model: config.organizerModel,
      messages,
      responseFormat: organizerResponseFormat,
      signal,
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
