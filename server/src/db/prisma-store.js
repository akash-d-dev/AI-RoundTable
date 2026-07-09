import { EventEmitter } from "node:events";
import { getPrisma } from "./prisma.js";

function toDiscussion(row) {
  if (!row) return null;
  return {
    id: row.id,
    conversationId: row.conversationId,
    exchangeIndex: row.exchangeIndex,
    question: row.question,
    context: row.context,
    mode: row.mode,
    models: row.models,
    rounds: row.rounds,
    status: row.status,
    error: row.error,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  };
}

function toConversation(row) {
  if (!row) return null;
  return {
    id: row.id,
    mode: row.mode,
    baseContext: row.baseContext,
    memory: row.memory,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  };
}

function toTurn(row) {
  return {
    id: row.id,
    discussionId: row.discussionId,
    model: row.model,
    alias: row.alias,
    round: row.round,
    phase: row.phase,
    status: row.status,
    content: row.content,
    payload: row.payload,
    latencyMs: row.latencyMs,
    error: row.error,
    createdAt: row.createdAt.toISOString(),
  };
}

function toEvent(row) {
  return {
    id: Number(row.id),
    discussionId: row.discussionId,
    type: row.type,
    payload: row.payload,
    createdAt: row.createdAt.toISOString(),
  };
}

function toBrief(row) {
  if (!row) return null;
  return {
    discussionId: row.discussionId,
    status: row.status,
    payload: row.payload,
    createdAt: row.createdAt.toISOString(),
  };
}

export class PrismaStore {
  constructor(prisma = getPrisma()) {
    this.prisma = prisma;
    this.emitter = new EventEmitter();
    this.emitter.setMaxListeners(200);
  }

  async migrate() {
    // Schema applied via `npx prisma migrate deploy`
  }

  async createDiscussion(discussion) {
    const row = await this.prisma.discussion.create({
      data: {
        id: discussion.id,
        conversationId: discussion.conversationId ?? null,
        exchangeIndex: discussion.exchangeIndex ?? null,
        question: discussion.question,
        context: discussion.context,
        mode: discussion.mode,
        models: discussion.models,
        rounds: discussion.rounds,
        status: discussion.status,
        error: discussion.error ?? null,
        createdAt: new Date(discussion.createdAt),
        updatedAt: new Date(discussion.updatedAt),
        expiresAt: new Date(discussion.expiresAt),
      },
    });
    return toDiscussion(row);
  }

  async createConversation(conversation) {
    const row = await this.prisma.conversation.create({
      data: {
        id: conversation.id,
        mode: conversation.mode,
        baseContext: conversation.baseContext,
        memory: conversation.memory ?? "",
        createdAt: new Date(conversation.createdAt),
        updatedAt: new Date(conversation.updatedAt),
        expiresAt: new Date(conversation.expiresAt),
      },
    });
    return toConversation(row);
  }

  async getConversation(id) {
    return toConversation(await this.prisma.conversation.findUnique({ where: { id } }));
  }

  async updateConversation(id, patch) {
    const current = await this.prisma.conversation.findUnique({ where: { id } });
    if (!current) return null;
    const row = await this.prisma.conversation.update({
      where: { id },
      data: {
        baseContext: patch.baseContext ?? current.baseContext,
        memory: patch.memory ?? current.memory,
        expiresAt: patch.expiresAt ? new Date(patch.expiresAt) : current.expiresAt,
      },
    });
    return toConversation(row);
  }

  async listDiscussionsByConversation(conversationId) {
    const rows = await this.prisma.discussion.findMany({
      where: { conversationId },
      orderBy: [{ exchangeIndex: "asc" }, { createdAt: "asc" }],
    });
    return rows.map(toDiscussion);
  }

  async conversationSnapshot(conversationId) {
    const conversation = await this.getConversation(conversationId);
    if (!conversation) return null;
    const discussions = await this.listDiscussionsByConversation(conversationId);
    return {
      conversation,
      exchanges: await Promise.all(discussions.map((discussion) => this.snapshot(discussion.id))),
    };
  }

  async updateDiscussion(id, patch) {
    const current = await this.prisma.discussion.findUnique({ where: { id } });
    if (!current) return null;

    const row = await this.prisma.discussion.update({
      where: { id },
      data: {
        status: patch.status ?? current.status,
        error: patch.error !== undefined ? patch.error : current.error,
      },
    });
    return toDiscussion(row);
  }

  async getDiscussion(id) {
    const row = await this.prisma.discussion.findUnique({ where: { id } });
    return toDiscussion(row);
  }

  async deleteDiscussion(id) {
    await this.prisma.discussion.delete({ where: { id } }).catch(() => null);
  }

  async deleteConversation(id) {
    await this.prisma.conversation.delete({ where: { id } }).catch(() => null);
  }

  async addTurn(turn) {
    const row = await this.prisma.turn.create({
      data: {
        id: turn.id,
        discussionId: turn.discussionId,
        model: turn.model,
        alias: turn.alias,
        round: turn.round,
        phase: turn.phase,
        status: turn.status,
        content: turn.content,
        payload: turn.payload,
        latencyMs: turn.latencyMs ?? null,
        error: turn.error ?? null,
        createdAt: new Date(turn.createdAt),
      },
    });
    return toTurn(row);
  }

  async listTurns(discussionId) {
    const rows = await this.prisma.turn.findMany({
      where: { discussionId },
      orderBy: [{ round: "asc" }, { createdAt: "asc" }],
    });
    return rows.map(toTurn);
  }

  async addEvent(discussionId, type, payload = {}) {
    const row = await this.prisma.discussionEvent.create({
      data: {
        discussionId,
        type,
        payload,
      },
    });
    const event = toEvent(row);
    this.emitter.emit(`event:${discussionId}`, event);
    return event;
  }

  async listEvents(discussionId, afterId = 0) {
    const rows = await this.prisma.discussionEvent.findMany({
      where: {
        discussionId,
        id: { gt: BigInt(afterId) },
      },
      orderBy: { id: "asc" },
    });
    return rows.map(toEvent);
  }

  onEvent(discussionId, listener) {
    const key = `event:${discussionId}`;
    this.emitter.on(key, listener);
    return () => this.emitter.off(key, listener);
  }

  async saveBrief(discussionId, status, payload) {
    const row = await this.prisma.brief.upsert({
      where: { discussionId },
      create: {
        discussionId,
        status,
        payload,
      },
      update: {
        status,
        payload,
        createdAt: new Date(),
      },
    });
    return toBrief(row);
  }

  async getBrief(discussionId) {
    const row = await this.prisma.brief.findUnique({ where: { discussionId } });
    return toBrief(row);
  }

  async snapshot(discussionId) {
    const discussion = await this.getDiscussion(discussionId);
    if (!discussion) return null;
    return {
      discussion,
      turns: await this.listTurns(discussionId),
      brief: await this.getBrief(discussionId),
    };
  }

  async deleteExpired(now = new Date()) {
    await this.prisma.conversation.deleteMany({ where: { expiresAt: { lte: now } } });
    await this.prisma.discussion.deleteMany({
      where: { conversationId: null, expiresAt: { lte: now } },
    });
  }
}
