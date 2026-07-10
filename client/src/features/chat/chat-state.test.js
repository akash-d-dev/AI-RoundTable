import { describe, expect, it } from "vitest";
import {
  applyConversationSnapshot,
  chatReducer,
  createChatState,
  mergeHistoryPage,
  resetWorkspace,
} from "./chat-state.js";

describe("chat state", () => {
  it("starts on a blank regular workspace with isolated modes", () => {
    const state = createChatState();

    expect(state.mode).toBe("regular");
    expect(state.workspaces.regular.conversationId).toBeNull();
    expect(state.workspaces.regular).not.toBe(state.workspaces.auditable);
    expect(state.histories.regular).not.toBe(state.histories.auditable);
  });

  it("resets a chat while retaining current configuration", () => {
    const workspace = {
      ...createChatState().workspaces.regular,
      context: "old context",
      conversationId: "conversation-1",
      input: "draft",
      rounds: 4,
      selectedModels: ["model-a", "model-b"],
      toolAccess: { internet: true },
    };

    expect(resetWorkspace(workspace)).toMatchObject({
      context: "",
      conversationId: null,
      input: "",
      rounds: 4,
      selectedModels: ["model-a", "model-b"],
      toolAccess: { internet: true },
    });
  });

  it("applies the latest discussion configuration from a saved snapshot", () => {
    const workspace = createChatState().workspaces.regular;
    const snapshot = {
      conversation: { id: "conversation-1", baseContext: "saved context" },
      exchanges: [{ discussion: { models: ["a", "b"], rounds: 3, tools: { internet: true } } }],
    };

    expect(applyConversationSnapshot(workspace, snapshot)).toMatchObject({
      conversationId: "conversation-1",
      context: "saved context",
      rounds: 3,
      selectedModels: ["a", "b"],
      toolAccess: { internet: true },
    });
  });

  it("deduplicates appended history pages", () => {
    const history = {
      ...createChatState().histories.regular,
      items: [{ id: "one" }],
    };
    const merged = mergeHistoryPage(history, { items: [{ id: "one" }, { id: "two" }], nextCursor: "next" }, true);

    expect(merged.items.map(({ id }) => id)).toEqual(["one", "two"]);
    expect(merged.nextCursor).toBe("next");
  });

  it("keeps workspace updates mode-specific", () => {
    const state = chatReducer(createChatState(), {
      type: "workspace/patch",
      mode: "regular",
      patch: { input: "regular draft" },
    });

    expect(state.workspaces.regular.input).toBe("regular draft");
    expect(state.workspaces.auditable.input).toBe("");
  });

  it("ignores a stale reset for a conversation that is no longer active", () => {
    const state = chatReducer(createChatState(), {
      type: "workspace/patch",
      mode: "regular",
      patch: { conversationId: "current" },
    });
    const next = chatReducer(state, {
      type: "workspace/reset",
      mode: "regular",
      expectedId: "stale",
    });

    expect(next.workspaces.regular.conversationId).toBe("current");
  });
});
