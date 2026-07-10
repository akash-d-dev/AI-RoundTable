import { describe, expect, it } from "vitest";
import {
  areAllRoundsCollapsed,
  collectRoundKeys,
  createCollapseState,
  normalizeCollapseState,
  toggleAllRoundsState,
  toggleRoundState,
} from "./collapse-state.js";

describe("collapse state", () => {
  it("uses an expanded default and normalizes invalid stored values", () => {
    expect(createCollapseState()).toEqual({ collapsedRounds: {} });
    expect(normalizeCollapseState({ collapsedRounds: null })).toEqual({ collapsedRounds: {} });
  });

  it("collapses all rounds and expands them all when switched off", () => {
    const roundKeys = ["exchange-1:0", "exchange-1:1"];
    const withCollapsedRound = toggleRoundState(createCollapseState(), "exchange-1:0");
    const collapsed = toggleAllRoundsState(withCollapsedRound, roundKeys);

    expect(collapsed).toEqual({
      collapsedRounds: { "exchange-1:0": true, "exchange-1:1": true },
    });
    expect(toggleAllRoundsState(collapsed, roundKeys)).toEqual({ collapsedRounds: {} });
  });

  it("toggles individual rounds without affecting other round state", () => {
    const first = toggleRoundState(createCollapseState(), "exchange-1:0");
    const second = toggleRoundState(first, "exchange-1:1");

    expect(second.collapsedRounds).toEqual({ "exchange-1:0": true, "exchange-1:1": true });
    expect(toggleRoundState(second, "exchange-1:0").collapsedRounds).toEqual({ "exchange-1:1": true });
  });

  it("detects when every round in the conversation is collapsed", () => {
    const conversation = {
      exchanges: [
        {
          discussion: { id: "exchange-1" },
          turns: [{ round: 0 }, { round: 1 }],
        },
      ],
    };
    const roundKeys = collectRoundKeys(conversation);
    const collapsed = toggleAllRoundsState(createCollapseState(), roundKeys);

    expect(roundKeys).toEqual(["exchange-1:0", "exchange-1:1"]);
    expect(areAllRoundsCollapsed(collapsed, roundKeys)).toBe(true);
    expect(areAllRoundsCollapsed(toggleRoundState(collapsed, "exchange-1:0"), roundKeys)).toBe(false);
  });
});
