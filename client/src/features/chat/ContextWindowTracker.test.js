import { describe, expect, it } from "vitest";
import { contextTone, formatTokens } from "./ContextWindowTracker.jsx";

describe("ContextWindowTracker helpers", () => {
  it("formats token totals and selects threshold colors", () => {
    expect(formatTokens(0)).toBe("0");
    expect(formatTokens(93_000)).toBe("93k");
    expect(contextTone(69).ring).toBe("text-mesh");
    expect(contextTone(70).ring).toBe("text-amber-500");
    expect(contextTone(80).ring).toBe("text-red-500");
  });
});
