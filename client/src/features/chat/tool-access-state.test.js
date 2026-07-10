import { describe, expect, it } from "vitest";
import { createToolAccessState, INTERNET_ACCESS, toggleToolAccess } from "./tool-access-state.js";

describe("tool access state", () => {
  it("defaults Internet access to disabled", () => {
    expect(createToolAccessState()).toEqual({ internet: false });
  });

  it("toggles Internet access without mutating another mode's state", () => {
    const auditable = toggleToolAccess(createToolAccessState(), INTERNET_ACCESS);
    const regular = createToolAccessState();

    expect(auditable).toEqual({ internet: true });
    expect(regular).toEqual({ internet: false });
  });
});
