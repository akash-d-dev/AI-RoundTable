import { describe, expect, it } from "vitest";
import {
  applyConversationSnapshot,
  applyStreamEvent,
  chatReducer,
  createChatState,
  mergeHistoryPage,
  resetWorkspace,
  stopDiscussion,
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
      context: "old context",
      conversationId: null,
      input: "",
      rounds: 4,
      selectedModels: ["model-a", "model-b"],
      toolAccess: { internet: true },
    });
  });

  it("applies the latest discussion configuration from a saved snapshot without replacing user context", () => {
    const workspace = {
      ...createChatState().workspaces.regular,
      context: "profile context",
    };
    const snapshot = {
      conversation: { id: "conversation-1", baseContext: "saved context" },
      exchanges: [{ discussion: { models: ["a", "b"], rounds: 3, tools: { internet: true } } }],
    };

    expect(applyConversationSnapshot(workspace, snapshot)).toMatchObject({
      conversationId: "conversation-1",
      context: "profile context",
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

  it("stops a first exchange without deleting its user message", () => {
    const workspace = {
      ...createChatState().workspaces.regular,
      conversationId: "conversation-1",
      conversation: {
        conversation: { id: "conversation-1", mode: "regular" },
        exchanges: [{ discussion: { id: "discussion-1", status: "running" }, turns: [], brief: null }],
      },
      rounds: 4,
    };

    expect(stopDiscussion(workspace, "discussion-1")).toMatchObject({
      conversation: { exchanges: [{ discussion: { id: "discussion-1", status: "cancelled" } }] },
      conversationId: "conversation-1",
      rounds: 4,
      isSubmitting: false,
    });
  });

  it("retains prior exchanges when the latest exchange stops", () => {
    const workspace = {
      ...createChatState().workspaces.regular,
      conversationId: "conversation-1",
      conversation: {
        conversation: { id: "conversation-1", mode: "regular" },
        exchanges: [
          { discussion: { id: "discussion-1", status: "completed" }, turns: [], brief: null },
          { discussion: { id: "discussion-2", status: "running" }, turns: [], brief: null },
        ],
      },
    };

    const next = stopDiscussion(workspace, "discussion-2");

    expect(next.conversationId).toBe("conversation-1");
    expect(next.conversation.exchanges.map((exchange) => exchange.discussion.id)).toEqual(["discussion-1", "discussion-2"]);
    expect(next.conversation.exchanges.at(-1).discussion.status).toBe("cancelled");
  });

  it("applies live deltas and replaces them with the completed turn", () => {
    const workspace = {
      ...createChatState().workspaces.regular,
      conversationId: "conversation-1",
      conversation: {
        conversation: { id: "conversation-1", mode: "regular" },
        exchanges: [{ discussion: { id: "discussion-1", status: "running" }, turns: [], brief: null }],
      },
    };
    const started = applyStreamEvent(workspace, "discussion-1", {
      type: "turn_started",
      data: { turn: { id: "turn-1", model: "model-a", round: 0, status: "streaming", content: "" } },
    });
    const streamed = applyStreamEvent(started, "discussion-1", {
      type: "turn_delta",
      data: { turnId: "turn-1", delta: "Hello" },
    });
    const completed = applyStreamEvent(streamed, "discussion-1", {
      type: "turn_completed",
      data: { turn: { id: "turn-1", model: "model-a", round: 0, status: "completed", content: "Hello world" } },
    });

    expect(streamed.liveTurns["discussion-1"]["turn-1"].content).toBe("Hello");
    expect(completed.liveTurns["discussion-1"]["turn-1"]).toBeUndefined();
    expect(completed.conversation.exchanges[0].turns[0].content).toBe("Hello world");
  });
});
