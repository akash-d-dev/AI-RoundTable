import { randomUUID } from "node:crypto";
import { regularTurnPayloadSchema, turnPayloadSchema } from "../../../shared/contracts.js";
import {
  buildCritiqueMessages,
  buildRegularDebateMessages,
  buildRegularRoundZeroMessages,
  buildRoundZeroMessages,
} from "../prompts/participant.js";
import { compactError, safeJsonParse } from "./json.js";
import { OrganizerService } from "./organizer.js";
import { buildExchangeContext, updateConversationMemory } from "./conversation-history.js";
import { TavilySearchService } from "./internet-search.js";
import { ToolCallingService } from "./tool-calling.js";
import { config } from "../config.js";

const ALIASES = ["Atlas", "Beacon", "Cipher", "Delta", "Echo"];

export class DiscussionOrchestrator {
  constructor({ store, meshGateway, retentionHours, internetSearch }) {
    this.store = store;
    this.meshGateway = meshGateway;
    this.toolCallingService = new ToolCallingService({
      meshGateway,
      internetSearch:
        internetSearch ??
        new TavilySearchService({
          apiKey: config.tavilyApiKey,
          searchUrl: config.tavilySearchUrl,
          timeoutMs: config.internetSearchTimeoutMs,
        }),
    });
    this.organizer = new OrganizerService(meshGateway, this.toolCallingService);
    this.retentionHours = retentionHours;
    this.abortControllers = new Map();
  }

  async create({
    question,
    context,
    mode = "auditable",
    models,
    rounds,
    tools = { internet: false },
    conversationId = null,
    exchangeIndex = null,
    expiresAt,
    userId = null,
  }) {
    const now = new Date();
    const discussionExpiresAt = userId ? null : expiresAt ? new Date(expiresAt) : new Date(now.getTime() + this.retentionHours * 60 * 60 * 1000);
    const discussion = {
      id: randomUUID(),
      conversationId,
      exchangeIndex,
      userId,
      question,
      context,
      mode,
      models,
      rounds,
      tools,
      status: "queued",
      error: null,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      expiresAt: discussionExpiresAt?.toISOString() ?? null,
    };

    await this.store.createDiscussion(discussion);
    await this.store.addEvent(discussion.id, "discussion_created", { discussion });

    const controller = new AbortController();
    this.abortControllers.set(discussion.id, controller);
    queueMicrotask(() => {
      this.run(discussion.id, controller.signal).catch(async (error) => {
        await this.failDiscussion(discussion.id, error);
      });
    });

    return discussion;
  }

  async createConversation({ mode, context, userId = null }) {
    const now = new Date();
    const expiresAt = userId ? null : new Date(now.getTime() + this.retentionHours * 60 * 60 * 1000);
    return this.store.createConversation({
      id: randomUUID(),
      mode,
      userId,
      baseContext: context,
      memory: "",
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      expiresAt: expiresAt?.toISOString() ?? null,
    });
  }

  async createExchange({ conversationId, question, context, models, rounds, tools }) {
    const conversation = await this.store.getConversation(conversationId);
    if (!conversation) return null;

    const snapshot = await this.store.conversationSnapshot(conversationId);
    const exchangeIndex = snapshot.exchanges.length + 1;
    const now = new Date();
    const expiresAt = conversation.userId ? null : new Date(now.getTime() + this.retentionHours * 60 * 60 * 1000).toISOString();
    const baseContext = context ?? conversation.baseContext;
    await this.store.updateConversation(conversationId, expiresAt ? { baseContext, expiresAt } : { baseContext });

    return this.create({
      question,
      context: buildExchangeContext({
        baseContext,
        memory: conversation.memory,
        exchanges: snapshot.exchanges,
      }),
      mode: conversation.mode,
      models,
      rounds,
      tools,
      conversationId,
      exchangeIndex,
      expiresAt,
      userId: conversation.userId ?? null,
    });
  }

  async cancel(discussionId) {
    const controller = this.abortControllers.get(discussionId);
    controller?.abort();
    this.abortControllers.delete(discussionId);
    await this.store.updateDiscussion(discussionId, { status: "cancelled" });
    await this.store.addEvent(discussionId, "discussion_cancelled", {});
    await this.refreshConversationMemory(discussionId);
  }

  async run(discussionId, signal) {
    if (signal.aborted) return;
    const discussion = await this.store.getDiscussion(discussionId);
    if (!discussion || discussion.status === "cancelled" || signal.aborted) return;

    await this.store.updateDiscussion(discussionId, { status: "running" });
    await this.store.addEvent(discussionId, "stage_started", { stage: "round_zero" });
    await this.runRoundZero(discussion, signal);
    this.throwIfAborted(signal);

    for (let round = 1; round <= discussion.rounds; round += 1) {
      await this.store.addEvent(discussionId, "stage_started", { stage: discussion.mode === "regular" ? "debate" : "critique", round });
      await this.runCritiqueRound(discussion, round, signal);
      this.throwIfAborted(signal);
    }

    await this.store.addEvent(discussionId, "stage_started", { stage: "organizer" });
    const successfulTurns = (await this.store.listTurns(discussionId)).filter((turn) => turn.status === "completed");
    const brief = await this.organizer.createBrief({
      discussion,
      turns: successfulTurns,
      signal,
      onToolEvent: this.createToolEventHandler(discussion, {
        model: config.organizerModel,
        round: null,
        phase: "organizer",
      }),
    });
    await this.store.saveBrief(discussionId, "completed", brief);
    await this.refreshConversationMemory(discussionId);
    await this.store.addEvent(discussionId, "brief_completed", { brief });
    await this.store.updateDiscussion(discussionId, { status: "completed" });
    await this.store.addEvent(discussionId, "discussion_completed", {});
    this.abortControllers.delete(discussionId);
  }

  async runRoundZero(discussion, signal) {
    const startedAt = Date.now();
    let rows;
    if (discussion.tools?.internet) {
      rows = await Promise.all(
        discussion.models.map(async (model, index) => {
          const alias = ALIASES[index] ?? `Model ${index + 1}`;
          const messages =
            discussion.mode === "regular"
              ? buildRegularRoundZeroMessages({
                  question: discussion.question,
                  context: discussion.context,
                  model,
                  internetEnabled: true,
                })
              : buildRoundZeroMessages({
                  question: discussion.question,
                  context: discussion.context,
                  alias,
                  internetEnabled: true,
                });
          try {
            return {
              model,
              content: await this.completeParticipant({
                discussion,
                model,
                messages,
                round: 0,
                phase: "independent",
                signal,
              }),
              latencyMs: Date.now() - startedAt,
            };
          } catch (error) {
            if (signal.aborted) return { model, content: "", error: "This operation was aborted" };
            return { model, content: "", error: compactError(error), latencyMs: Date.now() - startedAt };
          }
        }),
      );
    } else {
      try {
        rows = await this.meshGateway.compareInitial({
          models: discussion.models,
          messages:
            discussion.mode === "regular"
              ? buildRegularRoundZeroMessages({
                  question: discussion.question,
                  context: discussion.context,
                  model: "each selected model",
                })
              : buildRoundZeroMessages({
                  question: discussion.question,
                  context: discussion.context,
                  alias: "independent participant",
                }),
          mode: discussion.mode,
          signal,
        });
      } catch (error) {
        if (signal.aborted) return;
        rows = discussion.models.map((model) => ({ model, content: "", error: compactError(error) }));
      }
    }

    await Promise.all(
      rows.map((row, index) => {
        if (signal.aborted) return null;
        return this.recordTurn({
          discussionId: discussion.id,
          model: row.model,
          alias: ALIASES[index] ?? `Model ${index + 1}`,
          round: 0,
          phase: "independent",
          content: row.content,
          error: row.error,
          latencyMs: row.latencyMs ?? Date.now() - startedAt,
          mode: discussion.mode,
          signal,
        });
      }),
    );
  }

  async runCritiqueRound(discussion, round, signal) {
    const allTurns = await this.store.listTurns(discussion.id);
    const completedTurns = allTurns.filter((turn) => turn.status === "completed");

    await Promise.all(
      discussion.models.map(async (model, index) => {
        const alias = ALIASES[index] ?? `Model ${index + 1}`;
        const startedAt = Date.now();
        const messages =
          discussion.mode === "regular"
            ? buildRegularDebateMessages({
                question: discussion.question,
                context: discussion.context,
                model,
                round,
                priorTurns: completedTurns,
                internetEnabled: Boolean(discussion.tools?.internet),
              })
            : buildCritiqueMessages({
                question: discussion.question,
                context: discussion.context,
                alias,
                round,
                remainingRounds: discussion.rounds - round,
                ownTurns: completedTurns.filter((turn) => turn.model === model),
                peerTurns: completedTurns.filter((turn) => turn.model !== model),
                internetEnabled: Boolean(discussion.tools?.internet),
              });

        try {
          const content = await this.completeParticipant({
            discussion,
            model,
            messages,
            round,
            phase: discussion.mode === "regular" ? "debate" : "critique",
            signal,
          });
          await this.recordTurn({
            discussionId: discussion.id,
            model,
            alias,
            round,
            phase: discussion.mode === "regular" ? "debate" : "critique",
            content,
            latencyMs: Date.now() - startedAt,
            mode: discussion.mode,
            signal,
          });
        } catch (error) {
          if (signal.aborted) return;
          await this.recordTurn({
            discussionId: discussion.id,
            model,
            alias,
            round,
            phase: discussion.mode === "regular" ? "debate" : "critique",
            content: "",
            error: compactError(error),
            latencyMs: Date.now() - startedAt,
            mode: discussion.mode,
            signal,
          });
        }
      }),
    );
  }

  async recordTurn({ discussionId, model, alias, round, phase, content, error, latencyMs, mode, signal }) {
    if (signal?.aborted) return null;
    const payload = error
      ? {}
      : mode === "regular"
        ? regularTurnPayloadSchema.parse({ text: content })
        : parseAuditablePayload(content, model, round);

    const turn = {
      id: randomUUID(),
      discussionId,
      model,
      alias,
      round,
      phase,
      status: error ? "failed" : "completed",
      content,
      payload,
      latencyMs,
      error: error ?? null,
      createdAt: new Date().toISOString(),
    };

    await this.store.addTurn(turn);
    await this.store.addEvent(discussionId, "turn_completed", { turn });
    return turn;
  }

  async completeParticipant({ discussion, model, messages, round, phase, signal }) {
    if (discussion.tools?.internet) {
      return this.toolCallingService.complete({
        model,
        messages,
        mode: discussion.mode,
        signal,
        onToolEvent: this.createToolEventHandler(discussion, { model, round, phase }),
      });
    }
    return discussion.mode === "regular"
      ? this.meshGateway.completeText({ model, messages, mode: discussion.mode, signal })
      : this.meshGateway.completeJson({ model, messages, mode: discussion.mode, signal });
  }

  createToolEventHandler(discussion, context) {
    return (type, payload) => this.store.addEvent(discussion.id, type, { ...context, ...payload });
  }

  async failDiscussion(discussionId, error) {
    const message = compactError(error);
    if (message === "This operation was aborted" || message === "The operation was aborted") {
      const discussion = await this.store.getDiscussion(discussionId);
      if (discussion?.status !== "cancelled") {
        await this.store.updateDiscussion(discussionId, { status: "cancelled" });
        await this.store.addEvent(discussionId, "discussion_cancelled", {});
      }
      return;
    }

    await this.store.updateDiscussion(discussionId, { status: "failed", error: message });
    await this.store.addEvent(discussionId, "discussion_failed", { error: message });
  }

  async refreshConversationMemory(discussionId) {
    const discussion = await this.store.getDiscussion(discussionId);
    if (!discussion?.conversationId) return;
    const conversation = await this.store.getConversation(discussion.conversationId);
    if (!conversation) return;
    const snapshot = await this.store.conversationSnapshot(discussion.conversationId);
    const archivedExchange = snapshot?.exchanges.at(-3);
    const expiresAt = conversation.userId ? null : new Date(Date.now() + this.retentionHours * 60 * 60 * 1000).toISOString();
    if (!archivedExchange || conversation.memory.includes(`Exchange ${archivedExchange.discussion.exchangeIndex}:`)) {
      await this.store.updateConversation(discussion.conversationId, expiresAt ? { expiresAt } : {});
      return;
    }
    await this.store.updateConversation(discussion.conversationId, {
      memory: updateConversationMemory({
        memory: conversation.memory,
        discussion: archivedExchange.discussion,
        turns: archivedExchange.turns,
        brief: archivedExchange.brief,
      }),
      ...(expiresAt ? { expiresAt } : {}),
    });
  }

  throwIfAborted(signal) {
    if (signal.aborted) {
      throw new Error("This operation was aborted");
    }
  }
}

function prefixClaimIds(claims, model, round) {
  return claims.map((claim, index) => ({
    ...claim,
    id: `${model.replace(/[^a-z0-9]/gi, "_")}_r${round}_${claim.id || index + 1}`,
  }));
}

function parseAuditablePayload(content, model, round) {
  const parsed = safeJsonParse(content, {});
  return turnPayloadSchema.parse({
    ...parsed,
    claims: prefixClaimIds(parsed.claims ?? [], model, round),
  });
}
