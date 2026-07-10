import { z } from "zod";

export const MODEL_LIMITS = {
  min: 2,
  max: 5,
};

export const ROUND_LIMITS = {
  min: 1,
  max: 10,
};

export const CONVERSATION_HISTORY_LIMITS = {
  default: 20,
  max: 50,
};

export const PROMPT_LIMITS = {
  question: 2_000,
  context: 16_000,
  regularMaxTokens: 3_200,
  auditableMaxTokens: 6_400,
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
  "openai/gpt-4o-mini",
  "google/gemini-2.5-flash",
  "amazon/nova-micro-v1",
];

export const CURATED_MODELS = [
  {
    id: "openai/gpt-4o-mini",
    label: "GPT 4o Mini",
    provider: "OpenAI",
    roleHint: "Pragmatic generalist",
  },
  {
    id: "google/gemini-2.5-flash",
    label: "Gemini 2.5 Flash",
    provider: "Google",
    roleHint: "Fast structured thinker",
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
];

export const discussionModeSchema = z.enum(["regular", "auditable"]);

export const createDiscussionSchema = z.object({
  question: z.string().trim().min(1).max(PROMPT_LIMITS.question),
  context: z.string().trim().max(PROMPT_LIMITS.context).optional().default(""),
  mode: discussionModeSchema.default("auditable"),
  models: z
    .array(z.string().trim().min(3))
    .min(MODEL_LIMITS.min)
    .max(MODEL_LIMITS.max)
    .refine((models) => new Set(models).size === models.length, "Models must be unique."),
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

export const turnPayloadSchema = z.object({
  refrained: z.boolean().default(false),
  position: z.string().default(""),
  claims: z
    .array(
      z.object({
        id: z.string().min(1),
        text: z.string().min(1),
        confidence: z.enum(["low", "medium", "high"]).default("medium"),
      }),
    )
    .default([]),
  assumptions: z.array(z.string()).default([]),
  uncertainties: z.array(z.string()).default([]),
  risks: z.array(z.string()).default([]),
  openQuestions: z.array(z.string()).default([]),
  challengedClaimIds: z.array(z.string()).default([]),
  strongestDisagreement: z.string().default(""),
  retainedDissent: z.string().default(""),
  newInsight: z.string().default(""),
  changedPosition: z.boolean().default(false),
  changeReason: z.string().default(""),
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
