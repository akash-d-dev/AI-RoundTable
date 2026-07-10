import { describe, expect, it } from "vitest";
import {
  CONVERSATION_HISTORY_LIMITS,
  createDiscussionSchema,
  createExchangeSchema,
  listConversationsQuerySchema,
  regularTurnPayloadSchema,
  startConversationSchema,
  turnPayloadSchema,
} from "./contracts.js";

const basePayload = {
  question: "Which direction should we choose?",
  models: ["openai/gpt-4o-mini", "google/gemini-2.5-flash"],
  rounds: 1,
};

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

  it("accepts explicit refrain turns in both modes", () => {
    expect(regularTurnPayloadSchema.parse({ text: "", refrained: true }).refrained).toBe(true);
    expect(turnPayloadSchema.parse({ refrained: true }).refrained).toBe(true);
  });
});
