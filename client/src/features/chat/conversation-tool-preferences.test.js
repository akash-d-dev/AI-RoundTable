import { describe, expect, it } from "vitest";
import {
  getConversationInternetPreference,
  removeConversationInternetPreference,
  saveConversationInternetPreference,
} from "./conversation-tool-preferences.js";

function createStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

describe("conversation tool preferences", () => {
  it("stores Internet access independently for each conversation", () => {
    const storage = createStorage();
    saveConversationInternetPreference("chat-1", false, storage);
    saveConversationInternetPreference("chat-2", true, storage);

    expect(getConversationInternetPreference("chat-1", storage)).toBe(false);
    expect(getConversationInternetPreference("chat-2", storage)).toBe(true);
    expect(getConversationInternetPreference("unknown", storage)).toBeNull();
  });

  it("removes a deleted conversation preference", () => {
    const storage = createStorage();
    saveConversationInternetPreference("chat-1", false, storage);
    removeConversationInternetPreference("chat-1", storage);

    expect(getConversationInternetPreference("chat-1", storage)).toBeNull();
  });
});
