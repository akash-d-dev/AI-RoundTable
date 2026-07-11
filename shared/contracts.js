import { z } from "zod";

export const MODEL_LIMITS = {
  min: 2,
  max: 5,
};

export const ROUND_LIMITS = {
  min: 1,
  max: 5,
};

export const CONVERSATION_HISTORY_LIMITS = {
  default: 20,
  max: 50,
};

export const PROMPT_LIMITS = {
  question: 2_000,
  context: 16_000,
  regularMaxTokens: 10_000,
  auditableMaxTokens: 10_000,
};

export const CONTEXT_WINDOW = {
  limitTokens: 100_000,
  autoCompactAt: 80_000,
  compactTarget: 50_000,
  hardLimit: 95_000,
};

export const CONVERSATION_TITLE_LIMIT = 100;

export const toolAccessSchema = z
  .object({
    internet: z.boolean().default(false),
  })
  .default({ internet: false });

export const DEFAULT_MODELS = [
  "openai/gpt-4.1",
  "anthropic/claude-haiku-4.5",
];

export const CURATED_MODELS = [
  {
    id: "openai/gpt-5",
    label: "GPT 5",
    provider: "OpenAI",
    roleHint: "General-purpose frontier model",
  },
  {
    id: "openai/gpt-4.1",
    label: "GPT 4.1",
    provider: "OpenAI",
    roleHint: "Pragmatic generalist",
  },
  {
    id: "anthropic/claude-sonnet-5",
    label: "Claude Sonnet 5",
    provider: "Anthropic",
    roleHint: "Balanced Anthropic reasoner",
  },
  {
    id: "anthropic/claude-haiku-4.5",
    label: "Claude Haiku 4.5",
    provider: "Anthropic",
    roleHint: "Fast Anthropic responder",
  },
  {
    id: "google/gemini-3.1-flash-lite",
    label: "Gemini 3.1 Flash Lite",
    provider: "Google",
    roleHint: "Fast lightweight responder",
  },
  {
    id: "x-ai/grok-4.3",
    label: "Grok 4.3",
    provider: "xAI",
    roleHint: "Current-events analyst",
  },
  {
    id: "amazon/nova-micro-v1",
    label: "Nova Micro",
    provider: "Amazon",
    roleHint: "Fast concise responder",
  },
  {
    id: "mistral/mistral-large-3-675b-instruct",
    label: "Mistral Large 3",
    provider: "Mistral",
    roleHint: "Deep strategic reasoner",
  },
  {
    id: "deepseek/deepseek-chat",
    label: "DeepSeek Chat",
    provider: "DeepSeek",
    roleHint: "Cost-aware reasoner",
  },
  {
    id: "nvidia/nemotron-3-ultra-550b-a55b",
    label: "Nemotron 3 Ultra",
    provider: "NVIDIA",
    roleHint: "Large-scale open reasoner",
  },
];

export const SUMMARIZER_MODEL = {
  id: "anthropic/claude-haiku-4.5",
  label: "Claude Haiku 4.5",
  provider: "Anthropic",
  roleHint: "Final debate summarizer",
};

const CURATED_MODEL_IDS = new Set(CURATED_MODELS.map((model) => model.id));

export function filterSupportedParticipantModels(models = []) {
  return [...new Set(models)].filter((model) => CURATED_MODEL_IDS.has(model));
}

export const discussionModeSchema = z.enum(["regular", "auditable"]);

export const createDiscussionSchema = z.object({
  question: z.string().trim().min(1).max(PROMPT_LIMITS.question),
  context: z.string().trim().max(PROMPT_LIMITS.context).optional().default(""),
  mode: discussionModeSchema.default("auditable"),
  models: z
    .array(z.string().trim().min(3))
    .min(MODEL_LIMITS.min)
    .max(MODEL_LIMITS.max)
    .refine((models) => new Set(models).size === models.length, "Models must be unique.")
    .refine((models) => models.every((model) => CURATED_MODEL_IDS.has(model)), "Every participant model must be available in the current model catalog."),
  rounds: z.number().int().min(ROUND_LIMITS.min).max(ROUND_LIMITS.max),
  tools: toolAccessSchema,
});

export const createConversationSchema = z.object({
  mode: discussionModeSchema,
  context: z.string().trim().max(PROMPT_LIMITS.context).optional().default(""),
});

export const renameConversationSchema = z.object({
  title: z.string().trim().min(1).max(CONVERSATION_TITLE_LIMIT),
});

export const userContextSchema = z.object({
  mode: discussionModeSchema,
  context: z.string().trim().max(PROMPT_LIMITS.context),
});

export const createExchangeSchema = createDiscussionSchema.pick({
  question: true,
  context: true,
  models: true,
  rounds: true,
  tools: true,
});

export const startConversationSchema = createExchangeSchema.extend({
  mode: discussionModeSchema,
});

export const listConversationsQuerySchema = z.object({
  mode: discussionModeSchema.optional(),
  cursor: z.string().trim().min(1).max(200).optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(CONVERSATION_HISTORY_LIMITS.max)
    .default(CONVERSATION_HISTORY_LIMITS.default),
});

const nullableModelDefault = (schema) => z.preprocess((value) => value === null ? undefined : value, schema);
const modelString = () => nullableModelDefault(z.string().default(""));
const modelStringArray = () => nullableModelDefault(z.array(z.string()).default([]));
const modelBoolean = (defaultValue = false) => nullableModelDefault(z.boolean().default(defaultValue));

export const auditableParticipantWireSchema = z.strictObject({
  refrained: z.boolean(),
  position: z.string(),
  claims: z.array(z.strictObject({
    id: z.string(),
    text: z.string(),
    confidence: z.enum(["low", "medium", "high"]),
  })),
  assumptions: z.array(z.string()),
  uncertainties: z.array(z.string()),
  risks: z.array(z.string()),
  openQuestions: z.array(z.string()),
  challengedClaimIds: z.array(z.string()),
  strongestDisagreement: z.string(),
  retainedDissent: z.string(),
  newInsight: z.string(),
  changedPosition: z.boolean(),
  changeReason: z.string(),
});

export const turnPayloadSchema = z.object({
  refrained: modelBoolean(),
  position: modelString(),
  claims: nullableModelDefault(
    z.array(
      z.object({
        id: z.string().min(1),
        text: z.string().min(1),
        confidence: nullableModelDefault(z.enum(["low", "medium", "high"]).default("medium")),
      }),
    ).default([]),
  ),
  assumptions: modelStringArray(),
  uncertainties: modelStringArray(),
  risks: modelStringArray(),
  openQuestions: modelStringArray(),
  challengedClaimIds: modelStringArray(),
  strongestDisagreement: modelString(),
  retainedDissent: modelString(),
  newInsight: modelString(),
  changedPosition: modelBoolean(),
  changeReason: modelString(),
});

export const regularTurnPayloadSchema = z.object({
  text: z.string(),
  refrained: z.boolean().default(false),
});

export const discussionCompletionReasonSchema = z.enum(["round_limit_reached", "all_agents_refrained", "user_stopped"]);

export const briefItemSchema = z.object({
  title: z.string().min(1),
  text: z.string().min(1),
  sourceTurnIds: z.array(z.string().min(1)).min(1),
});

export const briefSchema = z.object({
  outcome: z.string().default(""),
  generationStatus: z.enum(["complete", "fallback"]).default("complete"),
  agreements: z.array(briefItemSchema).default([]),
  disagreements: z.array(briefItemSchema).default([]),
  tradeOffs: z.array(briefItemSchema).default([]),
  assumptions: z.array(briefItemSchema).default([]),
  unresolvedQuestions: z.array(briefItemSchema).default([]),
  opinionChanges: z.array(briefItemSchema).default([]),
  invalidItems: z.array(briefItemSchema).default([]),
});

export function estimateMeshCalls(modelCount, rounds) {
  return modelCount + modelCount * rounds + 1;
}
