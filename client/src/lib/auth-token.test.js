import { describe, expect, it } from "vitest";
import { ACCESS_TOKEN_STORAGE_KEY, clearAccessToken, getAccessToken, setAccessToken } from "./auth-token.js";

function storage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

describe("auth token storage", () => {
  it("stores, reads, and clears the access token", () => {
    const target = storage();
    setAccessToken("jwt", target);
    expect(target.getItem(ACCESS_TOKEN_STORAGE_KEY)).toBe("jwt");
    expect(getAccessToken(target)).toBe("jwt");
    clearAccessToken(target);
    expect(getAccessToken(target)).toBe("");
  });

  it("rejects empty tokens", () => {
    expect(() => setAccessToken("", storage())).toThrow(TypeError);
  });
});
