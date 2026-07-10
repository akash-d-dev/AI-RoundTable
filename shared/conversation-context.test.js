import { describe, expect, it } from "vitest";
import { appendDiscussionToContext } from "./conversation-context.js";

describe("appendDiscussionToContext", () => {
  it("carries the user prompt and completed model replies into the next context", () => {
    const context = appendDiscussionToContext("Existing context.", {
      discussion: { question: "Which language should I learn?" },
      turns: [
        { model: "openai/gpt-4o-mini", status: "completed", payload: { text: "Try JavaScript first." } },
        {
          model: "google/gemini-2.5-flash",
          status: "completed",
          payload: {
            position: "Python is a strong choice.",
            claims: [{ text: "Its ecosystem is broad." }],
            risks: ["It may not suit every role."],
          },
        },
        { model: "amazon/nova-micro-v1", status: "failed", content: "This operation was aborted" },
        { model: "mistral/mistral-large-3-675b-instruct", status: "completed", payload: { refrained: true, text: "" } },
      ],
    });

    expect(context).toContain("Existing context.");
    expect(context).toContain("User: Which language should I learn?");
    expect(context).toContain("openai/gpt-4o-mini: Try JavaScript first.");
    expect(context).toContain("google/gemini-2.5-flash: Python is a strong choice.");
    expect(context).toContain("Claims: Its ecosystem is broad.");
    expect(context).toContain("Risks: It may not suit every role.");
    expect(context).not.toContain("This operation was aborted");
    expect(context).not.toContain("mistral/mistral-large-3-675b-instruct");
  });
});
