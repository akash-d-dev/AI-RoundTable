import { CONTEXT_WINDOW, PROMPT_LIMITS } from "../../../shared/contracts.js";
import {
  buildExchangeContext,
  formatExchange,
  inferLegacyCompactionBoundary,
  isTerminalExchange,
} from "./conversation-history.js";

const MESSAGE_OVERHEAD_TOKENS = 4;
const PROMPT_OVERHEAD_TOKENS = 256;
const EXPECTED_TOKENS_PER_TURN = 1_200;
const SUMMARY_RESERVE_TOKENS = 2_500;

export function estimateTokens(value) {
  if (value === null || value === undefined || value === "") return 0;
  const serialized = typeof value === "string" ? value : JSON.stringify(value);
  const messageCount = Array.isArray(value) ? value.length : 1;
  return Math.ceil(serialized.length / 3) + messageCount * MESSAGE_OVERHEAD_TOKENS;
}

export function contextBoundary(conversation) {
  return Math.max(
    conversation?.compactedThroughExchange ?? 0,
    inferLegacyCompactionBoundary(conversation?.memory),
  );
}

export function calculateContextTokens(conversation, exchanges) {
  const context = buildExchangeContext({
    baseContext: conversation.baseContext,
    memory: conversation.memory,
    exchanges,
    compactedThroughExchange: contextBoundary(conversation),
  });
  const outputReserve = conversation.mode === "regular" ? PROMPT_LIMITS.regularMaxTokens : PROMPT_LIMITS.auditableMaxTokens;
  return estimateTokens(context) + PROMPT_OVERHEAD_TOKENS + outputReserve;
}

export function projectedExchangeTokens({ currentTokens, question, models, rounds }) {
  const turnCount = models.length * (rounds + 1);
  return currentTokens + estimateTokens(question) + turnCount * EXPECTED_TOKENS_PER_TURN;
}

export function contextUsage(conversation, exchanges) {
  const usedTokens = conversation.contextTokens || calculateContextTokens(conversation, exchanges);
  const boundary = contextBoundary(conversation);
  const eligibleCount = exchanges.filter(
    (exchange) => isTerminalExchange(exchange) && (exchange.discussion.exchangeIndex ?? 0) > boundary,
  ).length;
  return {
    usedTokens,
    limitTokens: CONTEXT_WINDOW.limitTokens,
    percentUsed: Math.min(100, Math.round((usedTokens / CONTEXT_WINDOW.limitTokens) * 100)),
    remainingTokens: Math.max(0, CONTEXT_WINDOW.limitTokens - usedTokens),
    estimated: true,
    autoCompactAt: CONTEXT_WINDOW.autoCompactAt,
    compactedAt: conversation.compactedAt ?? null,
    compactionCount: conversation.compactionCount ?? 0,
    canCompact: eligibleCount > 1,
    status: conversation.contextStatus ?? "ready",
    warning: conversation.contextWarning ?? null,
  };
}

export function withContextUsage(conversation, exchanges) {
  return { ...conversation, contextUsage: contextUsage(conversation, exchanges) };
}

export function assertPromptFits(messages, mode) {
  const outputReserve = mode === "regular" ? PROMPT_LIMITS.regularMaxTokens : PROMPT_LIMITS.auditableMaxTokens;
  const projected = estimateTokens(messages) + outputReserve;
  if (projected >= CONTEXT_WINDOW.hardLimit) {
    const error = new Error("This round would exceed the 100k context window. Reduce models or rounds, or compact the chat.");
    error.code = "CONTEXT_WINDOW_EXCEEDED";
    error.statusCode = 409;
    throw error;
  }
  return projected;
}

export class ContextCompactionService {
  constructor({ store, meshGateway, organizerModel }) {
    this.store = store;
    this.meshGateway = meshGateway;
    this.organizerModel = organizerModel;
    this.active = new Set();
  }

  async refresh(conversationId) {
    const snapshot = await this.store.conversationSnapshot(conversationId);
    if (!snapshot) return null;
    const boundary = contextBoundary(snapshot.conversation);
    const contextTokens = calculateContextTokens({ ...snapshot.conversation, compactedThroughExchange: boundary }, snapshot.exchanges);
    const conversation = await this.store.updateConversation(conversationId, {
      compactedThroughExchange: boundary,
      contextTokens,
    });
    return withContextUsage(conversation, snapshot.exchanges);
  }

  async compact(conversationId, { force = false, discussionId = null, signal } = {}) {
    if (this.active.has(conversationId)) {
      const error = new Error("Context compaction is already running.");
      error.code = "CONTEXT_COMPACTION_ACTIVE";
      error.statusCode = 409;
      throw error;
    }
    this.active.add(conversationId);
    try {
      const snapshot = await this.store.conversationSnapshot(conversationId);
      if (!snapshot) return null;
      const conversation = snapshot.conversation;
      const boundary = contextBoundary(conversation);
      const eligible = snapshot.exchanges.filter(
        (exchange) => isTerminalExchange(exchange) && (exchange.discussion.exchangeIndex ?? 0) > boundary,
      );
      if (eligible.length < 2) return this.refresh(conversationId);

      const currentTokens = calculateContextTokens(conversation, snapshot.exchanges);
      if (!force && currentTokens < CONTEXT_WINDOW.autoCompactAt) return this.refresh(conversationId);

      await this.setStatus(conversationId, "compacting", null, discussionId, "context_compaction_started", {
        contextUsage: contextUsage({ ...conversation, contextTokens: currentTokens, contextStatus: "compacting" }, snapshot.exchanges),
      });
      const candidates = selectCandidates(conversation, snapshot.exchanges, eligible, force);
      const summary = await this.createSummary(conversation.memory, candidates, signal);
      const compactedThroughExchange = candidates.at(-1).discussion.exchangeIndex;
      const updated = await this.store.updateConversation(conversationId, {
        memory: summary,
        compactedThroughExchange,
        compactedAt: new Date().toISOString(),
        compactionCount: (conversation.compactionCount ?? 0) + 1,
        contextStatus: "ready",
        contextWarning: null,
      });
      const nextContextTokens = calculateContextTokens(updated, snapshot.exchanges);
      const finalConversation = await this.store.updateConversation(conversationId, { contextTokens: nextContextTokens });
      const usage = contextUsage(finalConversation, snapshot.exchanges);
      await this.publish(discussionId, "context_compaction_completed", { contextUsage: usage });
      return { ...finalConversation, contextUsage: usage };
    } catch (error) {
      const warning = error.message || "Context compaction failed.";
      await this.store.updateConversation(conversationId, { contextStatus: "warning", contextWarning: warning });
      await this.publish(discussionId, "context_compaction_failed", { error: warning });
      throw error;
    } finally {
      this.active.delete(conversationId);
    }
  }

  async maybeCompact(conversationId, options = {}) {
    const conversation = await this.refresh(conversationId);
    if (!conversation || conversation.contextTokens < CONTEXT_WINDOW.autoCompactAt) return conversation;
    return this.compact(conversationId, options);
  }

  async createSummary(memory, exchanges, signal) {
    const messages = [
      {
        role: "system",
        content: [
          "Compact conversation history without losing information needed in later turns.",
          "Preserve user goals, supplied facts, preferences, decisions, disagreements, unresolved questions, URLs, citations, and opinion changes.",
          "Use concise plain text with stable headings. Do not add facts. Do not mention compaction.",
        ].join("\n"),
      },
      {
        role: "user",
        content: [
          memory ? `Existing summary:\n${memory}` : "",
          "Exchanges to compact:",
          exchanges.map(formatExchange).join("\n\n"),
        ].filter(Boolean).join("\n\n"),
      },
    ];
    assertPromptFits(messages, "regular");
    const summary = await this.meshGateway.completeText({
      model: this.organizerModel,
      messages,
      mode: "regular",
      signal,
    });
    if (!summary?.trim()) throw new Error("Context summarizer returned an empty response.");
    return summary.trim();
  }

  async setStatus(conversationId, status, warning, discussionId, event, payload) {
    await this.store.updateConversation(conversationId, { contextStatus: status, contextWarning: warning });
    await this.publish(discussionId, event, payload);
  }

  async publish(discussionId, type, payload) {
    if (!discussionId) return null;
    return this.store.addEvent(discussionId, type, payload);
  }
}

function selectCandidates(conversation, exchanges, eligible, force) {
  const selected = [];
  let remainingTokens = calculateContextTokens(conversation, exchanges) + SUMMARY_RESERVE_TOKENS;
  const minimumToCompact = force ? Math.max(1, eligible.length - 2) : 1;
  for (const exchange of eligible.slice(0, -1)) {
    if (selected.length >= minimumToCompact && remainingTokens <= CONTEXT_WINDOW.compactTarget) break;
    selected.push(exchange);
    remainingTokens -= estimateTokens(formatExchange(exchange));
  }
  return selected;
}
