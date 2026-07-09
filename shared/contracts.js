import { z } from "zod";

export const MODEL_LIMITS = {
  min: 2,
  max: 5,
};

export const ROUND_LIMITS = {
  min: 1,
  max: 10,
};

export const PROMPT_LIMITS = {
  question: 8_000,
  context: 16_000,
  maxTokens: 1_100,
};

export const DEFAULT_MODELS = [
  "openai/gpt-4o-mini",
  "anthropic/claude-haiku-4.5",
  "google/gemini-2.5-flash",
];

export const CURATED_MODELS = [
  {
    id: "openai/gpt-4o-mini",
    label: "GPT 4o Mini",
    provider: "OpenAI",
    roleHint: "Pragmatic generalist",
  },
  {
    id: "anthropic/claude-haiku-4.5",
    label: "Claude Haiku 4.5",
    provider: "Anthropic",
    roleHint: "Careful critic",
  },
  {
    id: "google/gemini-2.5-flash",
    label: "Gemini 2.5 Flash",
    provider: "Google",
    roleHint: "Fast structured thinker",
  },
  {
    id: "xai/grok-4",
    label: "Grok 4",
    provider: "xAI",
    roleHint: "Red team voice",
  },
  {
    id: "deepseek/deepseek-chat",
    label: "DeepSeek Chat",
    provider: "DeepSeek",
    roleHint: "Cost-aware reasoner",
  },
];

export const createDiscussionSchema = z.object({
  question: z.string().trim().min(12).max(PROMPT_LIMITS.question),
  context: z.string().trim().max(PROMPT_LIMITS.context).optional().default(""),
  models: z
    .array(z.string().trim().min(3))
    .min(MODEL_LIMITS.min)
    .max(MODEL_LIMITS.max)
    .refine((models) => new Set(models).size === models.length, "Models must be unique."),
  rounds: z.number().int().min(ROUND_LIMITS.min).max(ROUND_LIMITS.max),
});

export const turnPayloadSchema = z.object({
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
