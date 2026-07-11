import { describe, expect, it } from "vitest";
import {
  applyConversationSnapshot,
  applyStreamEvent,
  chatReducer,
  createChatState,
  mergeHistoryPage,
  normalizeParticipantSelection,
  resetWorkspace,
  failOptimisticExchange,
  startOptimisticExchange,
  stopDiscussion,
} from "./chat-state.js";

describe("chat state", () => {
  it("removes hidden legacy models and restores a valid visible selection", () => {
    expect(normalizeParticipantSelection([
      "openai/gpt-4o-mini",
      "google/gemini-2.5-flash",
      "openai/gpt-4.1",
      "anthropic/claude-haiku-4.5",
    ])).toEqual([
      "openai/gpt-4.1",
      "anthropic/claude-haiku-4.5",
    ]);

    expect(normalizeParticipantSelection(["openai/gpt-4.1"])).toEqual([
      "openai/gpt-4.1",
      "anthropic/claude-haiku-4.5",
    ]);
  });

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
      selectedModels: ["amazon/nova-micro-v1", "deepseek/deepseek-chat"],
      toolAccess: { internet: true },
    };

    expect(resetWorkspace(workspace)).toMatchObject({
      context: "old context",
      conversationId: null,
      input: "",
      rounds: 4,
      selectedModels: ["amazon/nova-micro-v1", "deepseek/deepseek-chat"],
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
      exchanges: [{ discussion: { models: ["amazon/nova-micro-v1", "deepseek/deepseek-chat"], rounds: 3, tools: { internet: true } } }],
    };

    expect(applyConversationSnapshot(workspace, snapshot)).toMatchObject({
      conversationId: "conversation-1",
      context: "profile context",
      rounds: 3,
      selectedModels: ["amazon/nova-micro-v1", "deepseek/deepseek-chat"],
      toolAccess: { internet: true },
    });
  });

  it("keeps a local Internet preference when a conversation snapshot refreshes", () => {
    const state = chatReducer(createChatState(), {
      type: "workspace/snapshot",
      mode: "regular",
      snapshot: {
        conversation: { id: "conversation-1" },
        exchanges: [{ discussion: { tools: { internet: true } } }],
      },
      toolAccess: { internet: false },
    });

    expect(state.workspaces.regular.toolAccess).toEqual({ internet: false });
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

  it("clears a stale running history status when the open discussion completes", () => {
    let state = createChatState();
    state = chatReducer(state, {
      type: "workspace/patch",
      mode: "regular",
      patch: {
        conversationId: "conversation-1",
        conversation: {
          conversation: { id: "conversation-1", mode: "regular" },
          exchanges: [{ discussion: { id: "discussion-1", status: "running" }, turns: [], brief: null }],
        },
      },
    });
    state = chatReducer(state, {
      type: "history/page",
      mode: "regular",
      page: { items: [{ id: "conversation-1", latestStatus: "running" }], nextCursor: null },
      append: false,
    });
    state = chatReducer(state, {
      type: "workspace/event",
      mode: "regular",
      discussionId: "discussion-1",
      event: { type: "discussion_completed", data: { completionReason: "round_limit_reached", endedAtRound: 1 } },
    });

    expect(state.histories.regular.items[0].latestStatus).toBe("completed");

    state = chatReducer(state, {
      type: "history/page",
      mode: "regular",
      page: { items: [{ id: "conversation-1", latestStatus: "running" }], nextCursor: null },
      append: false,
    });
    expect(state.histories.regular.items[0].latestStatus).toBe("completed");
  });

  it("clears sidebar running status when a completed snapshot is applied", () => {
    let state = createChatState();
    state = chatReducer(state, {
      type: "workspace/patch",
      mode: "regular",
      patch: { conversationId: "conversation-1" },
    });
    state = chatReducer(state, {
      type: "history/page",
      mode: "regular",
      page: { items: [{ id: "conversation-1", latestStatus: "running" }], nextCursor: null },
      append: false,
    });
    state = chatReducer(state, {
      type: "workspace/snapshot",
      mode: "regular",
      expectedId: "conversation-1",
      snapshot: {
        conversation: { id: "conversation-1", mode: "regular" },
        exchanges: [{ discussion: { id: "discussion-1", status: "completed", rounds: 2, models: [] }, turns: [], brief: null }],
      },
    });

    expect(state.histories.regular.items[0].latestStatus).toBe("completed");
  });

  it("shows a new exchange optimistically before the API responds", () => {
    const workspace = {
      ...createChatState().workspaces.regular,
      input: "Show now",
    };
    const next = startOptimisticExchange(workspace, {
      id: "optimistic-1",
      mode: "regular",
      question: "Show now",
      status: "submitting",
    });

    expect(next.input).toBe("");
    expect(next.isSubmitting).toBe(true);
    expect(next.conversation).toMatchObject({
      conversation: { mode: "regular" },
      exchanges: [{ discussion: { id: "optimistic-1", question: "Show now", status: "submitting" } }],
    });
  });

  it("removes only the failed optimistic exchange and restores its input", () => {
    const workspace = startOptimisticExchange({
      ...createChatState().workspaces.regular,
      conversationId: "conversation-1",
      conversation: {
        conversation: { id: "conversation-1", mode: "regular" },
        exchanges: [{ discussion: { id: "completed-1", status: "completed" }, turns: [], brief: null }],
      },
    }, {
      id: "optimistic-1",
      mode: "regular",
      question: "Retry me",
      status: "submitting",
    });
    const next = failOptimisticExchange(workspace, "optimistic-1", {
      error: "Request failed",
      errorCode: "",
      input: "Retry me",
    });

    expect(next.conversation.exchanges.map((exchange) => exchange.discussion.id)).toEqual(["completed-1"]);
    expect(next.input).toBe("Retry me");
    expect(next.isSubmitting).toBe(false);
    expect(next.error).toBe("Request failed");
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

  it("tracks Internet research status and deduplicates visible sources", () => {
    const workspace = {
      ...createChatState().workspaces.regular,
      conversation: {
        conversation: { id: "conversation-1", mode: "regular" },
        exchanges: [{ discussion: { id: "discussion-1", status: "running", tools: { internet: true } }, turns: [], brief: null }],
      },
    };
    const started = applyStreamEvent(workspace, "discussion-1", {
      type: "tool_started",
      data: { queries: ["current fixture"], currentDate: "2026-07-11" },
    });
    const first = applyStreamEvent(started, "discussion-1", {
      type: "tool_completed",
      data: { resultCount: 1, sources: [{ title: "FIFA fixture", url: "https://fifa.com/fixture" }] },
    });
    const repeated = applyStreamEvent(first, "discussion-1", {
      type: "tool_completed",
      data: { resultCount: 1, cached: true, sources: [{ title: "FIFA fixture", url: "https://fifa.com/fixture" }] },
    });

    expect(started.researchActivity["discussion-1"]).toMatchObject({ status: "searching", currentDate: "2026-07-11" });
    expect(repeated.researchActivity["discussion-1"]).toMatchObject({ status: "completed", cached: true, resultCount: 1 });
    expect(repeated.researchActivity["discussion-1"].sources).toEqual([{ title: "FIFA fixture", url: "https://fifa.com/fixture" }]);
  });

  it("clears a partial summary and exposes the retry attempt", () => {
    const workspace = {
      ...createChatState().workspaces.regular,
      conversation: {
        conversation: { id: "conversation-1", mode: "regular" },
        exchanges: [{ discussion: { id: "discussion-1", mode: "regular", status: "running" }, turns: [], brief: null }],
      },
      liveBriefs: {
        "discussion-1": { discussionId: "discussion-1", mode: "regular", content: "Partial summary", status: "streaming" },
      },
    };

    const retried = applyStreamEvent(workspace, "discussion-1", {
      type: "brief_retrying",
      data: { attempt: 2, maxAttempts: 2 },
    });

    expect(retried.liveBriefs["discussion-1"]).toMatchObject({
      content: "",
      status: "retrying",
      attempt: 2,
      maxAttempts: 2,
    });
  });

  it("applies context usage and compaction lifecycle events", () => {
    const workspace = {
      ...createChatState().workspaces.regular,
      conversationId: "conversation-1",
      conversation: {
        conversation: { id: "conversation-1", contextUsage: { usedTokens: 10_000, status: "ready" } },
        exchanges: [{ discussion: { id: "discussion-1", status: "running" }, turns: [], brief: null }],
      },
    };
    const started = applyStreamEvent(workspace, "discussion-1", {
      type: "context_compaction_started",
      data: { contextUsage: { usedTokens: 82_000, status: "compacting" } },
    });
    const completed = applyStreamEvent(started, "discussion-1", {
      type: "context_compaction_completed",
      data: { contextUsage: { usedTokens: 42_000, status: "ready", compactionCount: 1 } },
    });
    const warned = applyStreamEvent(completed, "discussion-1", {
      type: "context_compaction_failed",
      data: { error: "Summarizer unavailable" },
    });

    expect(started.conversation.conversation.contextUsage).toMatchObject({ usedTokens: 82_000, status: "compacting" });
    expect(completed.conversation.conversation.contextUsage).toMatchObject({ usedTokens: 42_000, compactionCount: 1 });
    expect(warned.conversation.conversation.contextUsage).toMatchObject({ status: "warning", warning: "Summarizer unavailable" });
  });
});
