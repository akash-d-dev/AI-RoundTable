import { describe, expect, it } from "vitest";
import {
  createConversationShareToken,
  createConversationShareTokenCodec,
  createPublicConversationSnapshot,
  digestConversationShareToken,
} from "./conversation-sharing.js";

describe("conversation sharing", () => {
  it("creates recoverable random tokens and stable digests", () => {
    const first = createConversationShareToken();
    const second = createConversationShareToken();
    const codec = createConversationShareTokenCodec("test-secret");
    const encrypted = codec.encrypt(first);

    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(second).not.toBe(first);
    expect(digestConversationShareToken(first)).toHaveLength(64);
    expect(codec.decrypt(encrypted)).toBe(first);
    expect(encrypted).not.toContain(first);
  });

  it("exports only viewer-safe fields", () => {
    const shared = createPublicConversationSnapshot(privateSnapshot());
    const serialized = JSON.stringify(shared);

    expect(shared.conversation).toEqual({
      mode: "auditable",
      title: "Private architecture review",
      createdAt: "2026-07-11T10:00:00.000Z",
      updatedAt: "2026-07-11T10:10:00.000Z",
    });
    expect(shared.exchanges[0].turns[0].payload).toEqual({ position: "Use capability links." });
    expect(shared.exchanges[0].brief.payload).toEqual({ outcome: "Use frozen snapshots.", agreements: [] });
    expect(serialized).not.toContain("user-secret");
    expect(serialized).not.toContain("private-memory");
    expect(serialized).not.toContain("hidden-context");
    expect(serialized).not.toContain("internal-tool-result");
    expect(serialized).not.toContain("provider-error");
  });

  it("rejects empty and running chats", () => {
    expect(() => createPublicConversationSnapshot({ conversation: {}, exchanges: [] })).toThrow("Only non-empty chats");
    const snapshot = privateSnapshot();
    snapshot.exchanges[0].discussion.status = "running";
    expect(() => createPublicConversationSnapshot(snapshot)).toThrow("Wait for the running chat");
  });
});

function privateSnapshot() {
  return {
    conversation: {
      id: "conversation-private",
      userId: "user-secret",
      mode: "auditable",
      title: "Private architecture review",
      baseContext: "hidden-context",
      memory: "private-memory",
      createdAt: "2026-07-11T10:00:00.000Z",
      updatedAt: "2026-07-11T10:10:00.000Z",
    },
    exchanges: [{
      discussion: {
        id: "discussion-1",
        userId: "user-secret",
        conversationId: "conversation-private",
        question: "How should sharing work?",
        context: "hidden-context",
        models: ["model-a"],
        tools: { internal: "internal-tool-result" },
        mode: "auditable",
        status: "completed",
        completionReason: "round_limit_reached",
        endedAtRound: 1,
        createdAt: "2026-07-11T10:01:00.000Z",
      },
      turns: [{
        id: "turn-1",
        discussionId: "discussion-1",
        model: "model-a",
        alias: "Model A",
        round: 0,
        phase: "independent",
        status: "completed",
        content: "Use capability links.",
        payload: { position: "Use capability links.", internal: "internal-tool-result" },
        latencyMs: 100,
        error: "provider-error",
        createdAt: "2026-07-11T10:02:00.000Z",
      }],
      brief: {
        discussionId: "discussion-1",
        status: "completed",
        payload: { outcome: "Use frozen snapshots.", agreements: [], internal: "internal-tool-result" },
        createdAt: "2026-07-11T10:03:00.000Z",
      },
    }],
  };
}
