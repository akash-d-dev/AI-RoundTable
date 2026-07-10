import { describe, expect, it, vi } from "vitest";
import {
  CONVERSATION_TITLE_MAX_LENGTH,
  decodeConversationCursor,
  deriveConversationTitle,
  encodeConversationCursor,
} from "./conversation-history.js";
import { PrismaStore } from "./prisma-store.js";

function conversationRow({ id, updatedAt, mode = "regular", question, title = null, count = 1 }) {
  return {
    id,
    mode,
    title,
    updatedAt: new Date(updatedAt),
    _count: { discussions: count },
    discussions: [{ question }],
  };
}

describe("conversation history helpers", () => {
  it("derives a compact title from the first question", () => {
    expect(deriveConversationTitle("  What   should\nwe build?  ")).toBe("What should we build?");
    expect(deriveConversationTitle(" ")).toBe("Untitled chat");

    const title = deriveConversationTitle("x".repeat(CONVERSATION_TITLE_MAX_LENGTH + 20));
    expect(title).toHaveLength(CONVERSATION_TITLE_MAX_LENGTH);
    expect(title.endsWith("…")).toBe(true);
  });

  it("round-trips the stable updatedAt/id cursor and rejects malformed cursors", () => {
    const encoded = encodeConversationCursor({ updatedAt: "2026-06-01T12:00:00.000Z", id: "chat-b" });
    expect(decodeConversationCursor(encoded)).toEqual({
      updatedAt: new Date("2026-06-01T12:00:00.000Z"),
      id: "chat-b",
    });
    expect(() => decodeConversationCursor("not-a-cursor")).toThrow("Invalid conversation cursor");
  });
});

describe("PrismaStore conversation history", () => {
  it("restores and updates early completion metadata", async () => {
    const current = {
      id: "discussion-1",
      userId: null,
      conversationId: null,
      exchangeIndex: null,
      question: "Continue?",
      context: "",
      mode: "regular",
      models: ["model-a", "model-b"],
      tools: { internet: false },
      rounds: 4,
      status: "running",
      completionReason: null,
      endedAtRound: null,
      error: null,
      createdAt: new Date("2026-07-10T00:00:00.000Z"),
      updatedAt: new Date("2026-07-10T00:00:00.000Z"),
      expiresAt: null,
    };
    const completed = {
      ...current,
      status: "completed",
      completionReason: "all_agents_refrained",
      endedAtRound: 2,
    };
    const prisma = {
      discussion: {
        findUnique: vi.fn().mockResolvedValue(current),
        update: vi.fn().mockResolvedValue(completed),
      },
    };
    const store = new PrismaStore(prisma);

    const updated = await store.updateDiscussion("discussion-1", {
      status: "completed",
      completionReason: "all_agents_refrained",
      endedAtRound: 2,
    });

    expect(prisma.discussion.update).toHaveBeenCalledWith({
      where: { id: "discussion-1" },
      data: {
        status: "completed",
        completionReason: "all_agents_refrained",
        endedAtRound: 2,
        error: null,
      },
    });
    expect(updated).toMatchObject({ completionReason: "all_agents_refrained", endedAtRound: 2 });
  });

  it("updates only the selected user context mode", async () => {
    const updatedAt = new Date("2026-06-01T00:00:00.000Z");
    const prisma = {
      user: {
        update: vi.fn().mockResolvedValue({
          id: "user-1",
          email: "person@example.test",
          displayName: "Person",
          avatarUrl: null,
          regularContext: "Regular profile",
          auditableContext: "Audit profile",
          createdAt: updatedAt,
          updatedAt,
        }),
      },
    };

    const user = await new PrismaStore(prisma).updateUserContext("user-1", "regular", "Regular profile");

    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { regularContext: "Regular profile" },
    });
    expect(user).toMatchObject({
      id: "user-1",
      regularContext: "Regular profile",
      auditableContext: "Audit profile",
    });
  });

  it("returns owner-scoped, non-empty summaries with a stable next cursor", async () => {
    const rows = [
      conversationRow({
        id: "chat-c",
        updatedAt: "2026-06-03T00:00:00.000Z",
        question: "  First   chat question ",
        title: "Renamed chat",
        count: 3,
      }),
      conversationRow({
        id: "chat-b",
        updatedAt: "2026-06-02T00:00:00.000Z",
        question: "Second chat question",
        count: 2,
      }),
      conversationRow({
        id: "chat-a",
        updatedAt: "2026-06-01T00:00:00.000Z",
        question: "Page two",
      }),
    ];
    const prisma = {
      conversation: { findMany: vi.fn().mockResolvedValue(rows) },
      discussion: {
        findMany: vi.fn().mockResolvedValue([
          { conversationId: "chat-b", status: "running" },
          { conversationId: "chat-b", status: "completed" },
          { conversationId: "chat-c", status: "cancelled" },
        ]),
      },
    };

    const page = await new PrismaStore(prisma).listConversationsForUser("user-1", {
      mode: "regular",
      limit: 2,
    });

    expect(prisma.conversation.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        userId: "user-1",
        mode: "regular",
        discussions: { some: {} },
      },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: 3,
      select: expect.objectContaining({ title: true }),
    }));
    expect(page.items).toEqual([
      {
        id: "chat-c",
        mode: "regular",
        title: "Renamed chat",
        updatedAt: "2026-06-03T00:00:00.000Z",
        exchangeCount: 3,
        latestStatus: "cancelled",
      },
      {
        id: "chat-b",
        mode: "regular",
        title: "Second chat question",
        updatedAt: "2026-06-02T00:00:00.000Z",
        exchangeCount: 2,
        latestStatus: "running",
      },
    ]);
    expect(decodeConversationCursor(page.nextCursor)).toEqual({
      updatedAt: new Date("2026-06-02T00:00:00.000Z"),
      id: "chat-b",
    });
  });

  it("applies both cursor keys and returns no next cursor on the final page", async () => {
    const prisma = {
      conversation: {
        findMany: vi.fn().mockResolvedValue([
          conversationRow({
            id: "chat-a",
            updatedAt: "2026-06-02T00:00:00.000Z",
            question: "Last chat",
          }),
        ]),
      },
      discussion: { findMany: vi.fn().mockResolvedValue([{ conversationId: "chat-a", status: "completed" }]) },
    };
    const cursor = encodeConversationCursor({
      updatedAt: "2026-06-02T00:00:00.000Z",
      id: "chat-b",
    });

    const page = await new PrismaStore(prisma).listConversationsForUser("user-1", { limit: 10, cursor });

    expect(prisma.conversation.findMany.mock.calls[0][0].where).toEqual({
      userId: "user-1",
      discussions: { some: {} },
      OR: [
        { updatedAt: { lt: new Date("2026-06-02T00:00:00.000Z") } },
        { updatedAt: new Date("2026-06-02T00:00:00.000Z"), id: { lt: "chat-b" } },
      ],
    });
    expect(page.nextCursor).toBeNull();
  });

  it("gets snapshots and deletes conversations only through their owner", async () => {
    const prisma = {
      conversation: {
        findFirst: vi.fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({
            id: "chat-1",
            userId: "user-1",
            mode: "regular",
            baseContext: "",
            memory: "",
            createdAt: new Date("2026-06-01T00:00:00.000Z"),
            updatedAt: new Date("2026-06-01T00:00:00.000Z"),
            expiresAt: null,
          }),
        deleteMany: vi.fn()
          .mockResolvedValueOnce({ count: 0 })
          .mockResolvedValueOnce({ count: 1 }),
      },
      discussion: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const store = new PrismaStore(prisma);

    expect(await store.conversationSnapshotForUser("chat-1", "other-user")).toBeNull();
    expect(await store.conversationSnapshotForUser("chat-1", "user-1")).toEqual({
      conversation: expect.objectContaining({ id: "chat-1", userId: "user-1" }),
      exchanges: [],
    });
    expect(await store.deleteConversationForUser("chat-1", "other-user")).toBe(false);
    expect(await store.deleteConversationForUser("chat-1", "user-1")).toBe(true);
    expect(prisma.conversation.deleteMany).toHaveBeenNthCalledWith(1, {
      where: { id: "chat-1", userId: "other-user" },
    });
  });

  it("keeps a custom title while legacy conversations use their first question", async () => {
    const updatedAt = new Date("2026-06-01T00:00:00.000Z");
    const prisma = {
      conversation: {
        findUnique: vi.fn().mockResolvedValue({
          id: "chat-1",
          userId: "user-1",
          mode: "regular",
          title: null,
          baseContext: "",
          memory: "",
          createdAt: updatedAt,
          updatedAt,
          expiresAt: null,
        }),
        update: vi.fn().mockResolvedValue({
          id: "chat-1",
          userId: "user-1",
          mode: "regular",
          title: "My renamed chat",
          baseContext: "",
          memory: "",
          createdAt: updatedAt,
          updatedAt,
          expiresAt: null,
        }),
      },
    };
    const updated = await new PrismaStore(prisma).updateConversation("chat-1", { title: "My renamed chat" });

    expect(prisma.conversation.update).toHaveBeenCalledWith({
      where: { id: "chat-1" },
      data: { title: "My renamed chat", baseContext: "", memory: "", expiresAt: null },
    });
    expect(updated.title).toBe("My renamed chat");
  });
});
