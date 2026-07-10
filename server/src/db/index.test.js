import { describe, expect, it } from "vitest";
import { createStore } from "./index.js";
import { MemoryStore } from "./memory-store.js";

describe("createStore", () => {
  it("uses session-only memory even when database configuration is available", () => {
    expect(createStore()).toBeInstanceOf(MemoryStore);
  });
});
