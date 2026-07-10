import { describe, expect, it } from "vitest";
import { isCompareDemoEnabled } from "./config.js";

describe("Compare diagnostic configuration", () => {
  it("accepts the explicit environment flag", () => {
    expect(isCompareDemoEnabled({ MESH_COMPARE_DEMO: "true" }, ["node", "server.js"])).toBe(true);
  });

  it("accepts the --demo startup argument", () => {
    expect(isCompareDemoEnabled({}, ["node", "server.js", "--demo"])).toBe(true);
  });

  it("stays disabled by default", () => {
    expect(isCompareDemoEnabled({}, ["node", "server.js"])).toBe(false);
  });
});
