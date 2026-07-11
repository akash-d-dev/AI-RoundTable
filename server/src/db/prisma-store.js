import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { getPrisma } from "./prisma.js";
import {
  decodeConversationCursor,
  deriveConversationTitle,
  encodeConversationCursor,
  normalizeHistoryLimit,
} from "./conversation-history.js";
import { withContextUsage } from "../services/context-window.js";

const DEFAULT_TOOLS = { internet: false };

function toIso(value) {
  return value ? value.toISOString() : null;
}

function toDiscussion(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.userId,
    conversationId: row.conversationId,
    exchangeIndex: row.exchangeIndex,
    question: row.question,
    context: row.context,
    mode: row.mode,
    models: row.models,
    tools: row.tools ?? DEFAULT_TOOLS,
    rounds: row.rounds,
    status: row.status,
    completionReason: row.completionReason ?? null,
    endedAtRound: row.endedAtRound ?? null,
    error: row.error,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    expiresAt: toIso(row.expiresAt),
  };
}

function toConversation(row) {
  if (!row) return null;
  return {
    id: row.id,
    mode: row.mode,
    title: row.title ?? null,
    baseContext: row.baseContext,
    memory: row.memory,
    compactedThroughExchange: row.compactedThroughExchange ?? 0,
    contextTokens: row.contextTokens ?? 0,
    compactedAt: toIso(row.compactedAt),
    compactionCount: row.compactionCount ?? 0,
    contextStatus: row.contextStatus ?? "ready",
    contextWarning: row.contextWarning ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    userId: row.userId,
    expiresAt: toIso(row.expiresAt),
  };
}

function toUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    avatarUrl: row.avatarUrl,
    regularContext: row.regularContext ?? "",
    auditableContext: row.auditableContext ?? "",
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toAuthSession(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.userId,
    tokenDigest: row.tokenDigest,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    user: toUser(row.user),
  };
}

function toConversationShare(row) {
  if (!row) return null;
  return {
    id: row.id,
    conversationId: row.conversationId,
    tokenDigest: row.tokenDigest,
    tokenCiphertext: row.tokenCiphertext,
    snapshot: row.snapshot,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    revokedAt: toIso(row.revokedAt),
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
        userId: discussion.userId ?? null,
        conversationId: discussion.conversationId ?? null,
        exchangeIndex: discussion.exchangeIndex ?? null,
        question: discussion.question,
        context: discussion.context,
        mode: discussion.mode,
        models: discussion.models,
        tools: discussion.tools ?? DEFAULT_TOOLS,
        rounds: discussion.rounds,
        status: discussion.status,
        completionReason: discussion.completionReason ?? null,
        endedAtRound: discussion.endedAtRound ?? null,
        error: discussion.error ?? null,
        createdAt: new Date(discussion.createdAt),
        updatedAt: new Date(discussion.updatedAt),
        expiresAt: discussion.expiresAt ? new Date(discussion.expiresAt) : null,
      },
    });
    return toDiscussion(row);
  }

  async createConversation(conversation) {
    const row = await this.prisma.conversation.create({
      data: {
        id: conversation.id,
        userId: conversation.userId ?? null,
        mode: conversation.mode,
        title: conversation.title ?? null,
        baseContext: conversation.baseContext,
        memory: conversation.memory ?? "",
        compactedThroughExchange: conversation.compactedThroughExchange ?? 0,
        contextTokens: conversation.contextTokens ?? 0,
        compactedAt: conversation.compactedAt ? new Date(conversation.compactedAt) : null,
        compactionCount: conversation.compactionCount ?? 0,
        contextStatus: conversation.contextStatus ?? "ready",
        contextWarning: conversation.contextWarning ?? null,
        createdAt: new Date(conversation.createdAt),
        updatedAt: new Date(conversation.updatedAt),
        expiresAt: conversation.expiresAt ? new Date(conversation.expiresAt) : null,
      },
    });
    return toConversation(row);
  }

  async getConversation(id) {
    return toConversation(await this.prisma.conversation.findUnique({ where: { id } }));
  }

  async getConversationForUser(id, userId) {
    return toConversation(await this.prisma.conversation.findFirst({ where: { id, userId } }));
  }

  async conversationSnapshotForUser(conversationId, userId) {
    const conversation = await this.getConversationForUser(conversationId, userId);
    if (!conversation) return null;
    const discussions = await this.listDiscussionsByConversation(conversationId);
    const exchanges = await Promise.all(discussions.map((discussion) => this.snapshot(discussion.id)));
    return { conversation: withContextUsage(conversation, exchanges), exchanges };
  }

  async listConversationsForUser(userId, { mode = null, limit = 20, cursor = null } = {}) {
    const pageSize = normalizeHistoryLimit(limit);
    const decodedCursor = decodeConversationCursor(cursor);
    const cursorFilter = decodedCursor
      ? {
          OR: [
            { updatedAt: { lt: decodedCursor.updatedAt } },
            { updatedAt: decodedCursor.updatedAt, id: { lt: decodedCursor.id } },
          ],
        }
      : {};

    const rows = await this.prisma.conversation.findMany({
      where: {
        userId,
        ...(mode ? { mode } : {}),
        discussions: { some: {} },
        ...cursorFilter,
      },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: pageSize + 1,
      select: {
        id: true,
        mode: true,
        title: true,
        updatedAt: true,
        _count: { select: { discussions: true } },
        discussions: {
          orderBy: [{ exchangeIndex: "asc" }, { createdAt: "asc" }, { id: "asc" }],
          take: 1,
          select: { question: true },
        },
      },
    });

    const hasNextPage = rows.length > pageSize;
    const pageRows = rows.slice(0, pageSize);
    const conversationIds = pageRows.map((row) => row.id);
    const latestDiscussions = conversationIds.length
      ? await this.prisma.discussion.findMany({
          where: { conversationId: { in: conversationIds } },
          orderBy: [
            { conversationId: "asc" },
            { exchangeIndex: "desc" },
            { updatedAt: "desc" },
            { id: "desc" },
          ],
          select: { conversationId: true, status: true },
        })
      : [];
    const latestStatusByConversation = new Map();
    for (const discussion of latestDiscussions) {
      if (!latestStatusByConversation.has(discussion.conversationId)) {
        latestStatusByConversation.set(discussion.conversationId, discussion.status);
      }
    }

    const items = pageRows.map((row) => ({
      id: row.id,
      mode: row.mode,
      title: row.title ?? deriveConversationTitle(row.discussions[0]?.question),
      updatedAt: row.updatedAt.toISOString(),
      exchangeCount: row._count.discussions,
      latestStatus: latestStatusByConversation.get(row.id) ?? null,
    }));
    const last = pageRows.at(-1);
    return {
      items,
      nextCursor: hasNextPage && last ? encodeConversationCursor(last) : null,
    };
  }

  async findLatestConversationForUser(userId, mode) {
    return toConversation(await this.prisma.conversation.findFirst({
      where: { userId, mode },
      orderBy: { updatedAt: "desc" },
    }));
  }

  async findActiveConversationByUserAndMode(userId, mode) {
    return this.findLatestConversationForUser(userId, mode);
  }

  async updateConversation(id, patch) {
    const current = await this.prisma.conversation.findUnique({ where: { id } });
    if (!current) return null;
    const row = await this.prisma.conversation.update({
      where: { id },
      data: {
        ...(Object.hasOwn(patch, "title") ? { title: patch.title } : {}),
        baseContext: patch.baseContext ?? current.baseContext,
        memory: patch.memory ?? current.memory,
        compactedThroughExchange: patch.compactedThroughExchange ?? current.compactedThroughExchange,
        contextTokens: patch.contextTokens ?? current.contextTokens,
        compactedAt: Object.hasOwn(patch, "compactedAt")
          ? (patch.compactedAt ? new Date(patch.compactedAt) : null)
          : current.compactedAt,
        compactionCount: patch.compactionCount ?? current.compactionCount,
        contextStatus: patch.contextStatus ?? current.contextStatus,
        contextWarning: Object.hasOwn(patch, "contextWarning") ? patch.contextWarning : current.contextWarning,
        expiresAt: Object.hasOwn(patch, "expiresAt")
          ? (patch.expiresAt ? new Date(patch.expiresAt) : null)
          : current.expiresAt,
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
    const exchanges = await Promise.all(discussions.map((discussion) => this.snapshot(discussion.id)));
    return { conversation: withContextUsage(conversation, exchanges), exchanges };
  }

  async getConversationShareByConversation(conversationId) {
    return toConversationShare(await this.prisma.conversationShare.findUnique({ where: { conversationId } }));
  }

  async getActiveConversationShareByTokenDigest(tokenDigest) {
    return toConversationShare(await this.prisma.conversationShare.findFirst({
      where: { tokenDigest, revokedAt: null },
    }));
  }

  async saveConversationShare(share) {
    const row = await this.prisma.conversationShare.upsert({
      where: { conversationId: share.conversationId },
      create: {
        id: share.id ?? randomUUID(),
        conversationId: share.conversationId,
        tokenDigest: share.tokenDigest,
        tokenCiphertext: share.tokenCiphertext,
        snapshot: share.snapshot,
        revokedAt: null,
      },
      update: {
        tokenDigest: share.tokenDigest,
        tokenCiphertext: share.tokenCiphertext,
        snapshot: share.snapshot,
        createdAt: new Date(),
        revokedAt: null,
      },
    });
    return toConversationShare(row);
  }

  async updateConversationShareSnapshot(conversationId, snapshot) {
    return toConversationShare(await this.prisma.conversationShare.update({
      where: { conversationId },
      data: { snapshot },
    }));
  }

  async revokeConversationShare(conversationId) {
    const result = await this.prisma.conversationShare.updateMany({
      where: { conversationId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return result.count > 0;
  }

  async updateDiscussion(id, patch) {
    const current = await this.prisma.discussion.findUnique({ where: { id } });
    if (!current) return null;

    const row = await this.prisma.discussion.update({
      where: { id },
      data: {
        status: patch.status ?? current.status,
        completionReason: Object.hasOwn(patch, "completionReason") ? patch.completionReason : current.completionReason,
        endedAtRound: Object.hasOwn(patch, "endedAtRound") ? patch.endedAtRound : current.endedAtRound,
        error: patch.error !== undefined ? patch.error : current.error,
      },
    });
    return toDiscussion(row);
  }

  async getDiscussion(id) {
    const row = await this.prisma.discussion.findUnique({ where: { id } });
    return toDiscussion(row);
  }

  async getDiscussionForUser(id, userId) {
    return toDiscussion(await this.prisma.discussion.findFirst({ where: { id, userId } }));
  }

  async upsertUser({ id, email, displayName = null, avatarUrl = null }) {
    const row = await this.prisma.user.upsert({
      where: { id },
      create: { id, email, displayName, avatarUrl },
      update: { email, displayName, avatarUrl },
    });
    return toUser(row);
  }

  async upsertGoogleUser({ googleSubject, email, displayName = null, avatarUrl = null }) {
    return this.upsertUser({ id: googleSubject, email, displayName, avatarUrl });
  }

  async getUser(id) {
    return toUser(await this.prisma.user.findUnique({ where: { id } }));
  }

  async updateUserContext(userId, mode, context) {
    const data = mode === "auditable" ? { auditableContext: context } : { regularContext: context };
    return toUser(await this.prisma.user.update({ where: { id: userId }, data }));
  }

  async createAuthSession(session) {
    const row = await this.prisma.authSession.create({
      data: {
        id: session.id ?? randomUUID(),
        userId: session.userId,
        tokenDigest: session.tokenDigest,
        expiresAt: new Date(session.expiresAt),
        createdAt: session.createdAt ? new Date(session.createdAt) : undefined,
      },
      include: { user: true },
    });
    return toAuthSession(row);
  }

  async getAuthSessionByTokenDigest(tokenDigest) {
    const row = await this.prisma.authSession.findUnique({
      where: { tokenDigest },
      include: { user: true },
    });
    return toAuthSession(row);
  }

  async findAuthSessionByTokenDigest(tokenDigest) {
    return this.getAuthSessionByTokenDigest(tokenDigest);
  }

  async findAuthSessionById(id) {
    const row = await this.prisma.authSession.findUnique({
      where: { id },
      include: { user: true },
    });
    return toAuthSession(row);
  }

  async deleteAuthSessionByTokenDigest(tokenDigest) {
    await this.prisma.authSession.delete({ where: { tokenDigest } }).catch(() => null);
  }

  async deleteAuthSessionById(id) {
    await this.prisma.authSession.delete({ where: { id } }).catch(() => null);
  }

  async deleteExpiredAuthSessions(now = new Date()) {
    await this.prisma.authSession.deleteMany({ where: { expiresAt: { lte: now } } });
  }

  async getGuestMeshUsage(ipHash) {
    const row = await this.prisma.guestMeshUsage.findUnique({ where: { ipHash } });
    return row?.meshHitsUsed ?? 0;
  }

  async reserveGuestMeshHits(ipHash, cost, limit) {
    if (!Number.isInteger(cost) || cost < 1 || !Number.isInteger(limit) || cost > limit) {
      return null;
    }

    // Use VALUES + ON CONFLICT. Prisma $queryRaw breaks INSERT...SELECT WHERE and returns no rows.
    const rows = await this.prisma.$queryRaw`
      INSERT INTO "guest_mesh_usage" ("ip_hash", "mesh_hits_used", "created_at", "updated_at")
      VALUES (${ipHash}, ${cost}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON CONFLICT ("ip_hash") DO UPDATE
      SET
        "mesh_hits_used" = "guest_mesh_usage"."mesh_hits_used" + ${cost},
        "updated_at" = CURRENT_TIMESTAMP
      WHERE "guest_mesh_usage"."mesh_hits_used" + ${cost} <= ${limit}
      RETURNING "mesh_hits_used"
    `;
    const used = rows[0]?.mesh_hits_used;
    return used == null ? null : Number(used);
  }

  async releaseGuestMeshHits(ipHash, cost) {
    const rows = await this.prisma.$queryRaw`
      UPDATE "guest_mesh_usage"
      SET
        "mesh_hits_used" = GREATEST(0, "mesh_hits_used" - ${cost}),
        "updated_at" = CURRENT_TIMESTAMP
      WHERE "ip_hash" = ${ipHash}
      RETURNING "mesh_hits_used"
    `;
    return rows[0]?.mesh_hits_used ?? 0;
  }

  async deleteDiscussion(id) {
    await this.prisma.discussion.delete({ where: { id } }).catch(() => null);
  }

  async deleteConversation(id) {
    await this.prisma.conversation.delete({ where: { id } }).catch(() => null);
  }

  async deleteConversationForUser(id, userId) {
    const result = await this.prisma.conversation.deleteMany({ where: { id, userId } });
    return result.count > 0;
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

  async getTurn(id) {
    const row = await this.prisma.turn.findUnique({ where: { id } });
    return row ? toTurn(row) : null;
  }

  async updateTurn(id, patch) {
    const row = await this.prisma.turn.update({
      where: { id },
      data: {
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.content !== undefined ? { content: patch.content } : {}),
        ...(patch.payload !== undefined ? { payload: patch.payload } : {}),
        ...(patch.latencyMs !== undefined ? { latencyMs: patch.latencyMs } : {}),
        ...(patch.error !== undefined ? { error: patch.error } : {}),
        ...(patch.createdAt !== undefined ? { createdAt: new Date(patch.createdAt) } : {}),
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

  publishEvent(discussionId, type, payload = {}) {
    const event = {
      id: null,
      discussionId,
      type,
      payload,
      createdAt: new Date().toISOString(),
    };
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
    await this.deleteExpiredAuthSessions(now);
  }
}
