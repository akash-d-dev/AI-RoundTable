import { describe, expect, it } from "vitest";
import { createSourceTurnResolver, resolveBriefItemSources } from "./auditable-citations.js";

describe("auditable citation resolution", () => {
  const turns = [
    { id: "turn-a", payload: { claims: [{ id: "amazon_nova_micro_v1_r0_policy" }] } },
    { id: "turn-b", payload: { claims: [{ id: "openai_gpt_4_1_mini_r3_claim1" }] } },
  ];

  it("accepts turn IDs and uniquely matching claim ID suffixes", () => {
    const resolve = createSourceTurnResolver(turns);

    expect(resolve("turn-a")).toBe("turn-a");
    expect(resolve("nova_micro_v1_r0_policy")).toBe("turn-a");
    expect(resolve("openai_gpt_4_1_mini_r3_claim1")).toBe("turn-b");
  });

  it("rejects unknown or ambiguous claim IDs", () => {
    const resolveUnknown = createSourceTurnResolver(turns);
    const resolveAmbiguous = createSourceTurnResolver([
      ...turns,
      { id: "turn-c", payload: { claims: [{ id: "other_claim1" }] } },
      { id: "turn-d", payload: { claims: [{ id: "another_claim1" }] } },
    ]);

    expect(resolveUnknown("missing")).toBeNull();
    expect(resolveAmbiguous("claim1")).toBeNull();
    expect(resolveBriefItemSources({ sourceTurnIds: ["missing"] }, resolveUnknown)).toBeNull();
  });
});
