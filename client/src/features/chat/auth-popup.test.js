import { describe, expect, it } from "vitest";
import {
  AUTH_CHANNEL_NAME,
  AUTH_STORAGE_KEY,
  AUTH_SUCCESS_MESSAGE,
  isAuthMessage,
  isAuthSuccessMessage,
  subscribeToAuthChannel,
  subscribeToAuthStorage,
  waitForAuthenticatedUser,
} from "./auth-popup.js";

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

  it("subscribes to and cleans up the same-origin auth channel", () => {
    let instance;
    class FakeBroadcastChannel {
      constructor(name) {
        this.name = name;
        this.listeners = new Set();
        instance = this;
      }

      addEventListener(_type, listener) {
        this.listeners.add(listener);
      }

      removeEventListener(_type, listener) {
        this.listeners.delete(listener);
      }

      close() {
        this.closed = true;
      }
    }
    const messages = [];
    const close = subscribeToAuthChannel((event) => messages.push(event.data), FakeBroadcastChannel);

    expect(instance.name).toBe(AUTH_CHANNEL_NAME);
    instance.listeners.forEach((listener) => listener({ data: { ok: true } }));
    expect(messages).toEqual([{ ok: true }]);

    close();
    expect(instance.listeners.size).toBe(0);
    expect(instance.closed).toBe(true);
  });

  it("accepts only valid auth storage signals and removes its listener", () => {
    const listeners = new Set();
    const target = {
      addEventListener: (_type, listener) => listeners.add(listener),
      removeEventListener: (_type, listener) => listeners.delete(listener),
    };
    const messages = [];
    const close = subscribeToAuthStorage((event) => messages.push(event.data), target);

    listeners.forEach((listener) => listener({ key: "other", newValue: "{}" }));
    listeners.forEach((listener) => listener({ key: AUTH_STORAGE_KEY, newValue: "not-json" }));
    listeners.forEach((listener) => listener({ key: AUTH_STORAGE_KEY, newValue: JSON.stringify({ type: AUTH_SUCCESS_MESSAGE, ok: true }) }));
    expect(messages).toEqual([{ type: AUTH_SUCCESS_MESSAGE, ok: true }]);

    close();
    expect(listeners.size).toBe(0);
  });
});
