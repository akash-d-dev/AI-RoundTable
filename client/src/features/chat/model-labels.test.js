import { describe, expect, it } from "vitest";
import { shortModelName } from "./model-labels.js";

describe("shortModelName", () => {
  it("uses the same full labels for raw turn model IDs and navbar model records", () => {
    expect(shortModelName("openai/gpt-4.1-mini")).toBe("GPT 4.1 Mini");
    expect(shortModelName("anthropic/claude-3-haiku")).toBe("Claude 3 Haiku");
    expect(shortModelName("xai/grok-4.1-fast-non-reasoning")).toBe("Grok 4.1 Fast Non-Reasoning");
    expect(shortModelName("openai/gpt-4o-mini")).toBe("GPT 4o Mini");
    expect(shortModelName("google/gemini-2.5-flash")).toBe("Gemini 2.5 Flash");
    expect(shortModelName("google/gemini-3.1-flash-lite-preview")).toBe("Gemini 3.1 Flash Lite");
    expect(shortModelName({ id: "mistral/mistral-large-3-675b-instruct", label: "Mistral Large 3" })).toBe("Mistral Large 3");
  });
});
