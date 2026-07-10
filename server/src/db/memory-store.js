import { EventEmitter } from "node:events";

export class MemoryStore {
  constructor() {
    this.discussions = new Map();
    this.conversations = new Map();
    this.turns = new Map();
    this.events = new Map();
    this.briefs = new Map();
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
  }

  async addTurn(turn) {
    const rows = this.turns.get(turn.discussionId) ?? [];
    rows.push(turn);
    this.turns.set(turn.discussionId, rows);
    return turn;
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
