import { describe, expect, it } from "vitest";
import {
  CONVERSATION_HISTORY_LIMITS,
  CURATED_MODELS,
  DEFAULT_MODELS,
  createDiscussionSchema,
  createExchangeSchema,
  listConversationsQuerySchema,
  regularTurnPayloadSchema,
  startConversationSchema,
  turnPayloadSchema,
  SUMMARIZER_MODEL,
} from "./contracts.js";

const basePayload = {
  question: "Which direction should we choose?",
  models: ["openai/gpt-4.1-mini", "xai/grok-4.1-fast-non-reasoning"],
  rounds: 1,
};

describe("model roster", () => {
  it("keeps participant models separate from the Claude Haiku 4.5 summarizer", () => {
    expect(CURATED_MODELS.map(({ id, label }) => ({ id, label }))).toEqual(expect.arrayContaining([
      { id: "xai/grok-4.1-fast-non-reasoning", label: "Grok 4.1 Fast Non-Reasoning" },
      { id: "openai/gpt-4.1-mini", label: "GPT 4.1 Mini" },
      { id: "google/gemini-3.1-flash-lite-preview", label: "Gemini 3.1 Flash Lite" },
    ]));
    expect(CURATED_MODELS.map((model) => model.id)).not.toContain("anthropic/claude-3-haiku");
    expect(CURATED_MODELS.map((model) => model.id)).not.toContain("google/gemini-2.5-flash");
    expect(CURATED_MODELS.map((model) => model.id)).not.toContain("openai/gpt-4o-mini");
    expect(DEFAULT_MODELS).toEqual([
      "openai/gpt-4.1-mini",
      "xai/grok-4.1-fast-non-reasoning",
    ]);
    expect(SUMMARIZER_MODEL).toMatchObject({ id: "anthropic/claude-haiku-4.5", label: "Claude Haiku 4.5" });
  });
});

describe("tool access contracts", () => {
  it("defaults Internet access to disabled", () => {
    expect(createDiscussionSchema.parse(basePayload).tools).toEqual({ internet: false });
  });

  it("accepts Internet access for an exchange", () => {
    expect(createExchangeSchema.parse({ ...basePayload, tools: { internet: true } }).tools).toEqual({ internet: true });
  });
});

describe("start conversation contract", () => {
  it("combines an explicit mode with the first exchange fields", () => {
    expect(
      startConversationSchema.parse({
        ...basePayload,
        mode: "regular",
        context: "  Prefer practical options.  ",
      }),
    ).toEqual({
      ...basePayload,
      mode: "regular",
      context: "Prefer practical options.",
      tools: { internet: false },
    });
  });

  it("requires a valid mode", () => {
    expect(() => startConversationSchema.parse(basePayload)).toThrow();
    expect(() => startConversationSchema.parse({ ...basePayload, mode: "private" })).toThrow();
  });

  it("keeps the existing exchange validation rules", () => {
    expect(() =>
      startConversationSchema.parse({
        ...basePayload,
        mode: "regular",
        models: [basePayload.models[0], basePayload.models[0]],
      }),
    ).toThrow("Models must be unique.");
    expect(() =>
      startConversationSchema.parse({
        ...basePayload,
        mode: "regular",
        models: ["openai/gpt-4.1-mini", "google/gemini-2.5-flash"],
      }),
    ).toThrow("Every participant model must be available in the current model catalog.");
  });
});

describe("conversation history query contract", () => {
  it("defaults the page size and leaves filters optional", () => {
    expect(listConversationsQuerySchema.parse({})).toEqual({
      limit: CONVERSATION_HISTORY_LIMITS.default,
    });
  });

  it("accepts a mode, opaque cursor, and coerced query-string limit", () => {
    expect(
      listConversationsQuerySchema.parse({
        mode: "auditable",
        cursor: "  cursor-token  ",
        limit: "12",
      }),
    ).toEqual({
      mode: "auditable",
      cursor: "cursor-token",
      limit: 12,
    });
  });

  it("rejects invalid filters and pagination bounds", () => {
    expect(() => listConversationsQuerySchema.parse({ mode: "private" })).toThrow();
    expect(() => listConversationsQuerySchema.parse({ cursor: "   " })).toThrow();
    expect(() => listConversationsQuerySchema.parse({ cursor: "x".repeat(201) })).toThrow();
    expect(() => listConversationsQuerySchema.parse({ limit: 0 })).toThrow();
    expect(() =>
      listConversationsQuerySchema.parse({ limit: CONVERSATION_HISTORY_LIMITS.max + 1 }),
    ).toThrow();
    expect(() => listConversationsQuerySchema.parse({ limit: "1.5" })).toThrow();
  });

  it("continues stripping unknown query keys", () => {
    expect(listConversationsQuerySchema.parse({ ignored: "value" })).toEqual({
      limit: CONVERSATION_HISTORY_LIMITS.default,
    });
  });
});

describe("turn payload contracts", () => {
  it("defaults existing spoken turns to not refrained", () => {
    expect(regularTurnPayloadSchema.parse({ text: "Keep debating." })).toEqual({ text: "Keep debating.", refrained: false });
    expect(turnPayloadSchema.parse({ position: "Keep debating." }).refrained).toBe(false);
  });

  it("normalizes nullable optional model fields", () => {
    expect(turnPayloadSchema.parse({
      position: "Keep debating.",
      changeReason: null,
      strongestDisagreement: null,
      changedPosition: null,
      openQuestions: null,
    })).toMatchObject({
      changeReason: "",
      strongestDisagreement: "",
      changedPosition: false,
      openQuestions: [],
    });
  });

  it("accepts explicit refrain turns in both modes", () => {
    expect(regularTurnPayloadSchema.parse({ text: "", refrained: true }).refrained).toBe(true);
    expect(turnPayloadSchema.parse({ refrained: true }).refrained).toBe(true);
  });
});
