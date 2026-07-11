import { EventEmitter } from "node:events";
import {
  decodeConversationCursor,
  deriveConversationTitle,
  encodeConversationCursor,
  normalizeHistoryLimit,
} from "./conversation-history.js";
import { withContextUsage } from "../services/context-window.js";

export class MemoryStore {
  constructor() {
    this.discussions = new Map();
    this.conversations = new Map();
    this.turns = new Map();
    this.events = new Map();
    this.briefs = new Map();
    this.conversationShares = new Map();
    this.guestMeshUsage = new Map();
    this.eventSeq = 1;
    this.emitter = new EventEmitter();
    this.emitter.setMaxListeners(200);
  }

  async migrate() {}

  async createDiscussion(discussion) {
    this.discussions.set(discussion.id, discussion);
    this.turns.set(discussion.id, []);
    this.events.set(discussion.id, []);
    return discussion;
  }

  async createConversation(conversation) {
    this.conversations.set(conversation.id, conversation);
    return conversation;
  }

  async getConversation(id) {
    return this.conversations.get(id) ?? null;
  }

  async getConversationForUser(id, userId) {
    const conversation = await this.getConversation(id);
    return conversation?.userId === userId ? conversation : null;
  }

  async updateConversation(id, patch) {
    const current = this.conversations.get(id);
    if (!current) return null;
    const next = { ...current, ...patch, updatedAt: new Date().toISOString() };
    this.conversations.set(id, next);
    return next;
  }

  async listDiscussionsByConversation(conversationId) {
    return [...this.discussions.values()]
      .filter((discussion) => discussion.conversationId === conversationId)
      .sort((a, b) => (a.exchangeIndex ?? 0) - (b.exchangeIndex ?? 0));
  }

  async findActiveConversationByUserAndMode(userId, mode) {
    return [...this.conversations.values()]
      .filter((conversation) => conversation.userId === userId && conversation.mode === mode)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0] ?? null;
  }

  async findLatestConversationForUser(userId, mode) {
    return this.findActiveConversationByUserAndMode(userId, mode);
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
    const rows = [];
    for (const conversation of this.conversations.values()) {
      if (conversation.userId !== userId || (mode && conversation.mode !== mode)) continue;
      const discussions = await this.listDiscussionsByConversation(conversation.id);
      if (!discussions.length) continue;
      rows.push({ conversation, discussions });
    }
    rows.sort((left, right) => {
      const byUpdatedAt = right.conversation.updatedAt.localeCompare(left.conversation.updatedAt);
      if (byUpdatedAt) return byUpdatedAt;
      if (left.conversation.id === right.conversation.id) return 0;
      return left.conversation.id < right.conversation.id ? 1 : -1;
    });
    const filteredRows = decodedCursor
      ? rows.filter(({ conversation }) => {
          const updatedAt = new Date(conversation.updatedAt);
          if (updatedAt < decodedCursor.updatedAt) return true;
          if (updatedAt > decodedCursor.updatedAt) return false;
          return conversation.id < decodedCursor.id;
        })
      : rows;
    const hasNextPage = filteredRows.length > pageSize;
    const pageRows = filteredRows.slice(0, pageSize);
    const items = pageRows.map(({ conversation, discussions }) => ({
      id: conversation.id,
      mode: conversation.mode,
      title: conversation.title ?? deriveConversationTitle(discussions[0]?.question),
      updatedAt: conversation.updatedAt,
      exchangeCount: discussions.length,
      latestStatus: discussions.at(-1)?.status ?? null,
    }));
    const last = pageRows.at(-1)?.conversation;
    return {
      items,
      nextCursor: hasNextPage && last ? encodeConversationCursor(last) : null,
    };
  }

  async conversationSnapshot(conversationId) {
    const conversation = await this.getConversation(conversationId);
    if (!conversation) return null;
    const discussions = await this.listDiscussionsByConversation(conversationId);
    const exchanges = await Promise.all(discussions.map((discussion) => this.snapshot(discussion.id)));
    return { conversation: withContextUsage(conversation, exchanges), exchanges };
  }

  async getConversationShareByConversation(conversationId) {
    return this.conversationShares.get(conversationId) ?? null;
  }

  async getActiveConversationShareByTokenDigest(tokenDigest) {
    return [...this.conversationShares.values()].find(
      (share) => share.tokenDigest === tokenDigest && !share.revokedAt,
    ) ?? null;
  }

  async saveConversationShare(share) {
    const now = new Date().toISOString();
    const current = this.conversationShares.get(share.conversationId);
    const next = {
      ...share,
      id: share.id ?? current?.id,
      createdAt: current?.revokedAt ? now : current?.createdAt ?? now,
      updatedAt: now,
      revokedAt: null,
    };
    this.conversationShares.set(share.conversationId, next);
    return next;
  }

  async updateConversationShareSnapshot(conversationId, snapshot) {
    const current = this.conversationShares.get(conversationId);
    if (!current || current.revokedAt) return null;
    const next = { ...current, snapshot, updatedAt: new Date().toISOString() };
    this.conversationShares.set(conversationId, next);
    return next;
  }

  async revokeConversationShare(conversationId) {
    const current = this.conversationShares.get(conversationId);
    if (!current || current.revokedAt) return false;
    this.conversationShares.set(conversationId, {
      ...current,
      revokedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    return true;
  }

  async updateDiscussion(id, patch) {
    const current = this.discussions.get(id);
    if (!current) return null;
    const next = { ...current, ...patch, updatedAt: new Date().toISOString() };
    this.discussions.set(id, next);
    return next;
  }

  async getDiscussion(id) {
    return this.discussions.get(id) ?? null;
  }

  async deleteDiscussion(id) {
    this.discussions.delete(id);
    this.turns.delete(id);
    this.events.delete(id);
    this.briefs.delete(id);
  }

  async deleteConversation(id) {
    const discussions = await this.listDiscussionsByConversation(id);
    await Promise.all(discussions.map((discussion) => this.deleteDiscussion(discussion.id)));
    this.conversations.delete(id);
    this.conversationShares.delete(id);
  }

  async deleteConversationForUser(id, userId) {
    const conversation = await this.getConversationForUser(id, userId);
    if (!conversation) return false;
    await this.deleteConversation(id);
    return true;
  }

  async getGuestMeshUsage(ipHash) {
    return this.guestMeshUsage.get(ipHash) ?? 0;
  }

  async reserveGuestMeshHits(ipHash, cost, limit) {
    const used = this.guestMeshUsage.get(ipHash) ?? 0;
    if (cost > limit || used + cost > limit) return null;
    const next = used + cost;
    this.guestMeshUsage.set(ipHash, next);
    return next;
  }

  async releaseGuestMeshHits(ipHash, cost) {
    const next = Math.max(0, (this.guestMeshUsage.get(ipHash) ?? 0) - cost);
    this.guestMeshUsage.set(ipHash, next);
    return next;
  }

  async addTurn(turn) {
    const rows = this.turns.get(turn.discussionId) ?? [];
    rows.push(turn);
    this.turns.set(turn.discussionId, rows);
    return turn;
  }

  async getTurn(id) {
    for (const rows of this.turns.values()) {
      const turn = rows.find((row) => row.id === id);
      if (turn) return { ...turn };
    }
    return null;
  }

  async updateTurn(id, patch) {
    for (const [discussionId, rows] of this.turns.entries()) {
      const index = rows.findIndex((row) => row.id === id);
      if (index < 0) continue;
      rows[index] = { ...rows[index], ...patch };
      this.turns.set(discussionId, rows);
      return { ...rows[index] };
    }
    return null;
  }

  async listTurns(discussionId) {
    return [...(this.turns.get(discussionId) ?? [])].sort((a, b) => {
      if (a.round !== b.round) return a.round - b.round;
      return a.createdAt.localeCompare(b.createdAt);
    });
  }

  async addEvent(discussionId, type, payload = {}) {
    const event = {
      id: this.eventSeq++,
      discussionId,
      type,
      payload,
      createdAt: new Date().toISOString(),
    };
    const events = this.events.get(discussionId) ?? [];
    events.push(event);
    this.events.set(discussionId, events);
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
    return (this.events.get(discussionId) ?? []).filter((event) => event.id > afterId);
  }

  onEvent(discussionId, listener) {
    const key = `event:${discussionId}`;
    this.emitter.on(key, listener);
    return () => this.emitter.off(key, listener);
  }

  async saveBrief(discussionId, status, payload) {
    const brief = {
      discussionId,
      status,
      payload,
      createdAt: new Date().toISOString(),
    };
    this.briefs.set(discussionId, brief);
    return brief;
  }

  async getBrief(discussionId) {
    return this.briefs.get(discussionId) ?? null;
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
    for (const conversation of this.conversations.values()) {
      if (conversation.expiresAt && new Date(conversation.expiresAt) <= now) {
        await this.deleteConversation(conversation.id);
      }
    }
    for (const discussion of this.discussions.values()) {
      if (discussion.expiresAt && new Date(discussion.expiresAt) <= now) {
        await this.deleteDiscussion(discussion.id);
      }
    }
  }
}
