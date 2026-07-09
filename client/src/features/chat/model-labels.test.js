import { describe, expect, it } from "vitest";
import { shortModelName } from "./model-labels.js";

describe("shortModelName", () => {
  it("uses the same short curated labels for raw turn model IDs and navbar model records", () => {
    expect(shortModelName("openai/gpt-4o-mini")).toBe("GPT Mini");
    expect(shortModelName("google/gemini-2.5-flash")).toBe("Gemini");
    expect(shortModelName({ id: "mistral/mistral-large-3-675b-instruct", label: "Mistral Large 3" })).toBe("Mistral Large 3");
  });
});
