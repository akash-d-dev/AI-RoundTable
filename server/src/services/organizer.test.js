import { describe, expect, it } from "vitest";
import { validateBriefSources } from "./organizer.js";

describe("validateBriefSources", () => {
  it("moves organizer items with missing turn citations to invalidItems", () => {
    const brief = {
      outcome: "Summary",
      agreements: [
        { title: "Valid", text: "Backed", sourceTurnIds: ["turn-a"] },
        { title: "Invalid", text: "Missing source", sourceTurnIds: ["turn-missing"] },
      ],
      disagreements: [],
      tradeOffs: [],
      assumptions: [],
      unresolvedQuestions: [],
      opinionChanges: [],
      invalidItems: [],
    };

    const result = validateBriefSources(brief, [{ id: "turn-a" }]);

    expect(result.agreements).toHaveLength(1);
    expect(result.agreements[0].title).toBe("Valid");
    expect(result.invalidItems).toHaveLength(1);
    expect(result.invalidItems[0].title).toBe("Invalid");
  });
});
