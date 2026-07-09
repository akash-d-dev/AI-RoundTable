import { describe, expect, it } from "vitest";
import { createCollapseState, normalizeCollapseState, toggleCompactState, toggleRoundState } from "./collapse-state.js";

describe("collapse state", () => {
  it("uses an expanded default and normalizes invalid stored values", () => {
    expect(createCollapseState()).toEqual({ compact: false, collapsedRounds: {} });
    expect(normalizeCollapseState({ compact: "yes", collapsedRounds: null })).toEqual({ compact: true, collapsedRounds: {} });
  });

  it("hides all rounds in compact mode and expands them all when switched off", () => {
    const withCollapsedRound = toggleRoundState(createCollapseState(), "exchange-1:0");
    const compact = toggleCompactState(withCollapsedRound);

    expect(compact).toEqual({ compact: true, collapsedRounds: { "exchange-1:0": true } });
    expect(toggleCompactState(compact)).toEqual({ compact: false, collapsedRounds: {} });
  });

  it("toggles individual rounds without affecting other round state", () => {
    const first = toggleRoundState(createCollapseState(), "exchange-1:0");
    const second = toggleRoundState(first, "exchange-1:1");

    expect(second.collapsedRounds).toEqual({ "exchange-1:0": true, "exchange-1:1": true });
    expect(toggleRoundState(second, "exchange-1:0").collapsedRounds).toEqual({ "exchange-1:1": true });
  });
});
