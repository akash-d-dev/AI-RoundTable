import { describe, expect, it } from "vitest";
import { createDiscussionSchema, createExchangeSchema } from "./contracts.js";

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
