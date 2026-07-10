import { describe, expect, it } from "vitest";
import { AUTH_SUCCESS_MESSAGE, isAuthMessage, isAuthSuccessMessage, waitForAuthenticatedUser } from "./auth-popup.js";

describe("Google popup messaging", () => {
  it("accepts only the success message from the login popup", () => {
    const popup = {};
    expect(isAuthSuccessMessage({ source: popup, data: { type: AUTH_SUCCESS_MESSAGE, ok: true } }, popup)).toBe(true);
    expect(isAuthSuccessMessage({ source: {}, data: { type: AUTH_SUCCESS_MESSAGE, ok: true } }, popup)).toBe(false);
    expect(isAuthSuccessMessage({ source: popup, data: { type: AUTH_SUCCESS_MESSAGE, ok: false } }, popup)).toBe(false);
    expect(isAuthSuccessMessage({ source: popup, data: { type: "other" } }, popup)).toBe(false);
  });

  it("recognizes a failure message from the login popup", () => {
    const popup = {};
    const event = { source: popup, data: { type: AUTH_SUCCESS_MESSAGE, ok: false, message: "Unavailable" } };
    expect(isAuthMessage(event, popup)).toBe(true);
    expect(isAuthSuccessMessage(event, popup)).toBe(false);
  });

  it("retries the account lookup while the callback cookie becomes available", async () => {
    let attempts = 0;
    const user = await waitForAuthenticatedUser(
      async () => {
        attempts += 1;
        return attempts < 3 ? { user: null } : { user: { id: "user-1" } };
      },
      { delayMs: 0, wait: async () => {} },
    );
    expect(user).toEqual({ id: "user-1" });
    expect(attempts).toBe(3);
  });
});
