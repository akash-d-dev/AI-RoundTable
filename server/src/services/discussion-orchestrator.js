import { randomUUID } from "node:crypto";
import { auditableParticipantWireSchema, CONTEXT_WINDOW, regularTurnPayloadSchema, turnPayloadSchema } from "../../../shared/contracts.js";
import {
  buildCritiqueMessages,
  buildRegularDebateMessages,
  buildRegularRoundZeroMessages,
  buildRoundZeroMessages,
  isRegularRefrainResponse,
  isRefrainResponse,
  participantResponseFormat,
  REFRAIN_TOKEN,
} from "../prompts/participant.js";
import { shortModelName } from "../../../shared/model-labels.js";
import { compactError, parseJsonResult } from "./json.js";
import { fallbackBriefFromTurns, fallbackRegularBrief, OrganizerService } from "./organizer.js";
import { buildExchangeContext } from "./conversation-history.js";
import {
  assertPromptFits,
  ContextCompactionService,
  projectedExchangeTokens,
} from "./context-window.js";
import { TavilySearchService } from "./internet-search.js";
import { ToolCallingService } from "./tool-calling.js";
import { config } from "../config.js";

const ALIASES = ["Atlas", "Beacon", "Cipher", "Delta", "Echo"];
const PUBLIC_TURN_ERROR = "An error occurred while generating this model response.";
const PUBLIC_DISCUSSION_ERROR = "An error occurred while running the council.";

export class DiscussionOrchestrator {
  constructor({
    store,
    meshGateway,
    retentionHours,
    internetSearch,
    participantTimeoutMs = config.participantResponseTimeoutMs,
    summaryTimeoutMs = config.summaryResponseTimeoutMs,
    summaryMaxAttempts = config.summaryMaxAttempts,
  }) {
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
    this.organizer = new OrganizerService(meshGateway);
    this.contextCompaction = new ContextCompactionService({
      store,
      meshGateway,
      organizerModel: config.organizerModel,
    });
    this.retentionHours = retentionHours;
    this.participantTimeoutMs = participantTimeoutMs;
    this.summaryTimeoutMs = summaryTimeoutMs;
    this.summaryMaxAttempts = Math.max(1, summaryMaxAttempts);
    this.abortControllers = new Map();
    this.stoppedDiscussionIds = new Set();
    this.settledStoppedRuns = new Set();
    this.runningDiscussionIds = new Set();
    this.activeTurnStreams = new Map();
    this.activeBriefStreams = new Map();
    this.retryingTurnIds = new Set();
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
      completionReason: null,
      endedAtRound: null,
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
      }).finally(() => {
        this.abortControllers.delete(discussion.id);
        if (this.stoppedDiscussionIds.has(discussion.id)) {
          this.settledStoppedRuns.add(discussion.id);
          this.cleanupStoppedRun(discussion.id);
        } else {
          this.activeTurnStreams.delete(discussion.id);
          this.activeBriefStreams.delete(discussion.id);
        }
        this.runningDiscussionIds.delete(discussion.id);
      });
    });

    return discussion;
  }

  async createConversation({ mode, context, userId = null }) {
    const now = new Date();
    const expiresAt = userId ? null : new Date(now.getTime() + this.retentionHours * 60 * 60 * 1000);
    const conversation = await this.store.createConversation({
      id: randomUUID(),
      mode,
      title: null,
      userId,
      baseContext: context,
      memory: "",
      compactedThroughExchange: 0,
      contextTokens: 0,
      compactedAt: null,
      compactionCount: 0,
      contextStatus: "ready",
      contextWarning: null,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      expiresAt: expiresAt?.toISOString() ?? null,
    });
    return this.contextCompaction.refresh(conversation.id);
  }

  async createExchange({ conversationId, question, context, models, rounds, tools }) {
    let conversation = await this.store.getConversation(conversationId);
    if (!conversation) return null;
    const baseContext = context ?? conversation.baseContext;
    const contextAdjustment = Math.ceil((baseContext.length - conversation.baseContext.length) / 3);

    await this.contextCompaction.refresh(conversationId);
    let snapshot = await this.store.conversationSnapshot(conversationId);
    conversation = snapshot.conversation;
    let projectedTokens = projectedExchangeTokens({
      currentTokens: snapshot.conversation.contextUsage.usedTokens + contextAdjustment,
      question,
      models,
      rounds,
      mode: conversation.mode,
    });
    if (conversation.userId && projectedTokens >= CONTEXT_WINDOW.autoCompactAt) {
      await this.contextCompaction.compact(conversationId, { force: true });
      snapshot = await this.store.conversationSnapshot(conversationId);
      conversation = snapshot.conversation;
      projectedTokens = projectedExchangeTokens({
        currentTokens: conversation.contextUsage.usedTokens + contextAdjustment,
        question,
        models,
        rounds,
        mode: conversation.mode,
      });
    }
    if (projectedTokens >= CONTEXT_WINDOW.hardLimit) {
      const error = new Error("This exchange would exceed the 100k context window. Reduce the number of models or rounds, or compact the chat.");
      error.code = "CONTEXT_WINDOW_EXCEEDED";
      error.statusCode = 409;
      throw error;
    }

    const exchangeIndex = snapshot.exchanges.length + 1;
    const now = new Date();
    const expiresAt = conversation.userId ? null : new Date(now.getTime() + this.retentionHours * 60 * 60 * 1000).toISOString();
    const contextTokens = Math.max(0, conversation.contextUsage.usedTokens + contextAdjustment);
    await this.store.updateConversation(
      conversationId,
      expiresAt ? { baseContext, contextTokens, expiresAt } : { baseContext, contextTokens },
    );

    return this.create({
      question,
      context: buildExchangeContext({
        baseContext,
        memory: conversation.memory,
        exchanges: snapshot.exchanges,
        compactedThroughExchange: conversation.compactedThroughExchange,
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

  async compactConversation(conversationId, signal) {
    const discussions = await this.store.listDiscussionsByConversation(conversationId);
    if (discussions.some((discussion) => ["queued", "running"].includes(discussion.status))) {
      const error = new Error("Wait for the active discussion to finish before compacting context.");
      error.code = "DISCUSSION_ACTIVE";
      error.statusCode = 409;
      throw error;
    }
    await this.contextCompaction.compact(conversationId, { force: true, signal });
    return this.store.conversationSnapshot(conversationId);
  }

  async retryTurn(discussionId, turnId) {
    if (this.retryingTurnIds.has(turnId)) {
      throw serviceError("This model response is already retrying.", "TURN_RETRY_ACTIVE", 409);
    }
    const [discussion, turn] = await Promise.all([
      this.store.getDiscussion(discussionId),
      this.store.getTurn(turnId),
    ]);
    if (!discussion || !turn || turn.discussionId !== discussionId || !discussion.conversationId) {
      throw serviceError("Model response not found.", "TURN_NOT_FOUND", 404);
    }
    if (discussion.status !== "completed" || turn.status !== "failed") {
      throw serviceError("Only failed responses from completed discussions can be retried.", "TURN_NOT_RETRYABLE", 409);
    }

    this.retryingTurnIds.add(turnId);
    const controller = new AbortController();
    this.abortControllers.set(discussionId, controller);
    this.runningDiscussionIds.add(discussionId);
    await this.store.updateDiscussion(discussionId, { status: "running", error: null });
    try {
      await this.runTurnRetry({ discussion, turn, signal: controller.signal });
      return this.store.conversationSnapshot(discussion.conversationId);
    } catch (error) {
      await this.failDiscussion(discussionId, error);
      throw error;
    } finally {
      this.retryingTurnIds.delete(turnId);
      this.abortControllers.delete(discussionId);
      this.runningDiscussionIds.delete(discussionId);
      this.activeTurnStreams.delete(discussionId);
      this.activeBriefStreams.delete(discussionId);
    }
  }

  async runTurnRetry({ discussion, turn, signal }) {
    const startedAt = Date.now();
    const priorTurns = (await this.store.listTurns(discussion.id))
      .filter((row) => row.status === "completed" && row.id !== turn.id && row.round < turn.round);
    const messages = retryMessages({ discussion, turn, priorTurns });
    const draft = this.startTurnStream({
      discussion,
      model: turn.model,
      alias: turn.alias,
      round: turn.round,
      phase: turn.phase,
      id: turn.id,
    });
    try {
      const content = await this.completeParticipant({
        discussion,
        model: turn.model,
        messages,
        round: turn.round,
        phase: turn.phase,
        signal,
        onDelta: (delta) => this.appendTurnDelta(discussion, draft, delta),
      });
      await this.finishTurnStream({
        discussion,
        draft,
        content,
        latencyMs: Date.now() - startedAt,
        signal,
        replace: true,
      });
    } catch (error) {
      if (this.isStopped(discussion.id, signal)) throw error;
      logAuditableError("retried participant response failed", error, { discussionId: discussion.id, turnId: turn.id });
      await this.finishTurnStream({
        discussion,
        draft,
        content: "",
        error: PUBLIC_TURN_ERROR,
        latencyMs: Date.now() - startedAt,
        signal,
        replace: true,
      });
      await this.store.updateDiscussion(discussion.id, { status: "completed" });
      await this.store.addEvent(discussion.id, "turn_retry_failed", { turnId: turn.id, error: PUBLIC_TURN_ERROR });
      await this.store.addEvent(discussion.id, "discussion_completed", {
        completionReason: discussion.completionReason,
        endedAtRound: discussion.endedAtRound,
      });
      return;
    }

    const successfulTurns = (await this.store.listTurns(discussion.id)).filter(isSpokenTurn);
    await this.store.addEvent(discussion.id, "stage_started", { stage: "organizer", reason: "turn_retry" });
    const briefStream = this.startBriefStream(discussion);
    const generatedBrief = await this.createBriefWithRetry({ discussion, turns: successfulTurns, briefStream, signal });
    const payload = annotateEarlyCompletion(generatedBrief, discussion.completionReason, discussion.endedAtRound, discussion.mode);
    const brief = await this.store.saveBrief(discussion.id, "completed", payload);
    this.activeBriefStreams.delete(discussion.id);
    await this.store.addEvent(discussion.id, "brief_completed", { brief });
    await this.store.updateDiscussion(discussion.id, { status: "completed", error: null });
    const refreshedConversation = await this.contextCompaction.refresh(discussion.conversationId);
    if (refreshedConversation?.contextUsage) {
      await this.store.addEvent(discussion.id, "context_usage_updated", {
        contextUsage: refreshedConversation.contextUsage,
      });
    }
    await this.store.addEvent(discussion.id, "discussion_completed", {
      completionReason: discussion.completionReason,
      endedAtRound: discussion.endedAtRound,
      retriedTurnId: turn.id,
    });
  }

  async cancel(discussionId) {
    this.stoppedDiscussionIds.add(discussionId);
    const controller = this.abortControllers.get(discussionId);
    controller?.abort();
    this.abortControllers.delete(discussionId);

    const discussion = await this.store.getDiscussion(discussionId);
    if (!discussion) {
      this.stoppedDiscussionIds.delete(discussionId);
      return { ok: true, snapshot: null };
    }
    if (!["queued", "running"].includes(discussion.status)) {
      if (discussion.status !== "cancelled" || !this.runningDiscussionIds.has(discussionId)) {
        this.stoppedDiscussionIds.delete(discussionId);
      }
      return { ok: true, snapshot: await this.store.snapshot(discussionId) };
    }

    await this.persistStoppedStreams(discussion);
    const retainedTurns = await this.store.listTurns(discussionId);
    const endedAtRound = retainedTurns.length ? Math.max(...retainedTurns.map((turn) => turn.round)) : null;
    await this.store.updateDiscussion(discussionId, {
      status: "cancelled",
      completionReason: "user_stopped",
      endedAtRound,
    });
    await this.store.addEvent(discussionId, "discussion_cancelled", {
      completionReason: "user_stopped",
      endedAtRound,
    });
    const snapshot = await this.store.snapshot(discussionId);
    this.cleanupStoppedRun(discussionId);
    return { ok: true, snapshot };
  }

  liveSnapshot(discussionId) {
    return {
      turns: [...(this.activeTurnStreams.get(discussionId)?.values() ?? [])].map(publicLiveTurn),
      brief: this.activeBriefStreams.has(discussionId)
        ? publicLiveBrief(this.activeBriefStreams.get(discussionId))
        : null,
    };
  }

  async run(discussionId, signal) {
    this.runningDiscussionIds.add(discussionId);
    this.throwIfStopped(discussionId, signal);
    const discussion = await this.store.getDiscussion(discussionId);
    if (!discussion) return;
    this.throwIfStopped(discussionId, signal);

    await this.store.updateDiscussion(discussionId, { status: "running" });
    await this.store.addEvent(discussionId, "stage_started", { stage: "round_zero" });
    await this.runRoundZero(discussion, signal);
    this.throwIfStopped(discussionId, signal);

    let completionReason = "round_limit_reached";
    let endedAtRound = discussion.rounds;
    for (let round = 1; round <= discussion.rounds; round += 1) {
      this.throwIfStopped(discussionId, signal);
      await this.store.addEvent(discussionId, "stage_started", { stage: discussion.mode === "regular" ? "debate" : "critique", round });
      const roundTurns = await this.runCritiqueRound(discussion, round, signal);
      this.throwIfStopped(discussionId, signal);
      if (didAllAgentsRefrain(roundTurns, discussion.models.length)) {
        completionReason = "all_agents_refrained";
        endedAtRound = round;
        await this.store.addEvent(discussionId, "debate_ended_early", { completionReason, endedAtRound });
        break;
      }
    }

    await this.store.addEvent(discussionId, "stage_started", { stage: "organizer" });
    const successfulTurns = (await this.store.listTurns(discussionId)).filter(isSpokenTurn);
    const briefStream = this.startBriefStream(discussion);
    const generatedBrief = await this.createBriefWithRetry({ discussion, turns: successfulTurns, briefStream, signal });
    this.throwIfStopped(discussionId, signal);
    const brief = annotateEarlyCompletion(generatedBrief, completionReason, endedAtRound, discussion.mode);
    const savedBrief = await this.store.saveBrief(discussionId, "completed", brief);
    this.activeBriefStreams.delete(discussionId);
    this.throwIfStopped(discussionId, signal);
    await this.store.addEvent(discussionId, "brief_completed", { brief: savedBrief });
    await this.store.updateDiscussion(discussionId, { status: "completed", completionReason, endedAtRound });
    const contextConversation = await (discussion.userId
      ? this.contextCompaction.maybeCompact(discussion.conversationId, { discussionId, signal })
      : this.contextCompaction.refresh(discussion.conversationId))
      .catch(() => this.contextCompaction.refresh(discussion.conversationId));
    if (contextConversation?.contextUsage) {
      await this.store.addEvent(discussionId, "context_usage_updated", {
        contextUsage: contextConversation.contextUsage,
      });
    }
    this.throwIfStopped(discussionId, signal);
    await this.store.addEvent(discussionId, "discussion_completed", { completionReason, endedAtRound });
  }

  async runRoundZero(discussion, signal) {
    const startedAt = Date.now();
    if (discussion.tools?.internet) {
      return Promise.all(
        discussion.models.map(async (model, index) => {
          const alias = ALIASES[index] ?? `Model ${index + 1}`;
          const draft = this.startTurnStream({
            discussion,
            model,
            alias,
            round: 0,
            phase: "independent",
          });
          const messages =
            discussion.mode === "regular"
              ? buildRegularRoundZeroMessages({
                  question: discussion.question,
                  context: discussion.context,
                  model: shortModelName(model),
                  participantCount: discussion.models.length,
                  internetEnabled: true,
                })
              : buildRoundZeroMessages({
                  question: discussion.question,
                  context: discussion.context,
                  alias: shortModelName(model),
                  participantCount: discussion.models.length,
                  internetEnabled: true,
                });
          try {
            const content = await this.completeParticipant({
              discussion,
              model,
              messages,
              round: 0,
              phase: "independent",
              signal,
              onDelta: (delta) => this.appendTurnDelta(discussion, draft, delta),
            });
            return await this.finishTurnStream({ discussion, draft, content, latencyMs: Date.now() - startedAt, signal });
          } catch (error) {
            if (this.isStopped(discussion.id, signal)) return null;
            logAuditableError("opening participant response failed", error, {
              discussionId: discussion.id,
              model,
              round: 0,
            });
            return this.finishTurnStream({
              discussion,
              draft,
              content: "",
              error: PUBLIC_TURN_ERROR,
              latencyMs: Date.now() - startedAt,
              signal,
            });
          }
        }),
      );
    }

    const draftsByModel = new Map(discussion.models.map((model, index) => [
      model,
      this.startTurnStream({
        discussion,
        model,
        alias: ALIASES[index] ?? `Model ${index + 1}`,
        round: 0,
        phase: "independent",
      }),
    ]));
    const messages = discussion.mode === "regular"
      ? buildRegularRoundZeroMessages({
          question: discussion.question,
          context: discussion.context,
          model: "each selected model",
          participantCount: discussion.models.length,
        })
      : buildRoundZeroMessages({
          question: discussion.question,
          context: discussion.context,
          alias: "independent participant",
          participantCount: discussion.models.length,
        });
    let rows;
    try {
      const compare = this.meshGateway.compareInitialStream?.bind(this.meshGateway) ?? this.meshGateway.compareInitial.bind(this.meshGateway);
      assertPromptFits(messages, discussion.mode);
      rows = await compare({
        models: discussion.models,
        messages,
        mode: discussion.mode,
        signal,
        onDelta: (model, delta) => this.appendTurnDelta(discussion, draftsByModel.get(model), delta),
      });
    } catch (error) {
      if (this.isStopped(discussion.id, signal)) return [];
      logAuditableError("opening comparison failed", error, { discussionId: discussion.id });
      rows = discussion.models.map((model) => ({ model, content: "", error: PUBLIC_TURN_ERROR }));
    }

    rows = rows.map((row) => {
      if (!row.error) return row;
      if (row.error !== PUBLIC_TURN_ERROR) {
        logAuditableError("opening model response failed", row.error, {
          discussionId: discussion.id,
          model: row.model,
          round: 0,
        });
      }
      return { ...row, error: PUBLIC_TURN_ERROR };
    });

    return Promise.all(rows.map(async (row) => {
      let content = row.content;
      let error = row.error;
      if (!error && discussion.mode === "auditable") {
        try {
          content = await this.validateOrRepairAuditableContent({
            discussion,
            model: row.model,
            messages,
            content,
            round: 0,
            signal,
          });
        } catch (validationError) {
          logAuditableError("opening response validation failed", validationError, {
            discussionId: discussion.id,
            model: row.model,
            round: 0,
          });
          content = "";
          error = PUBLIC_TURN_ERROR;
        }
      }
      const turnInput = {
        discussion,
        draft: draftsByModel.get(row.model),
        content,
        error,
        latencyMs: row.latencyMs ?? Date.now() - startedAt,
        signal,
      };
      return this.finishTurnStream(turnInput);
    }));
  }

  async runCritiqueRound(discussion, round, signal) {
    const allTurns = await this.store.listTurns(discussion.id);
    const completedTurns = allTurns.filter((turn) => turn.status === "completed");

    return Promise.all(
      discussion.models.map(async (model, index) => {
        const alias = ALIASES[index] ?? `Model ${index + 1}`;
        const startedAt = Date.now();
        const phase = discussion.mode === "regular" ? "debate" : "critique";
        const draft = this.startTurnStream({ discussion, model, alias, round, phase });
        const messages =
          discussion.mode === "regular"
            ? buildRegularDebateMessages({
                question: discussion.question,
                context: discussion.context,
                model: shortModelName(model),
                participantCount: discussion.models.length,
                round,
                remainingRounds: discussion.rounds - round,
                priorTurns: completedTurns,
                internetEnabled: Boolean(discussion.tools?.internet),
              })
            : buildCritiqueMessages({
                question: discussion.question,
                context: discussion.context,
                alias: shortModelName(model),
                participantCount: discussion.models.length,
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
            phase,
            signal,
            onDelta: (delta) => this.appendTurnDelta(discussion, draft, delta),
          });
          return await this.finishTurnStream({
            discussion,
            draft,
            content,
            latencyMs: Date.now() - startedAt,
            signal,
          });
        } catch (error) {
          if (this.isStopped(discussion.id, signal)) return null;
          logAuditableError("participant response failed", error, {
            discussionId: discussion.id,
            model,
            round,
          });
          return await this.finishTurnStream({
            discussion,
            draft,
            content: "",
            error: PUBLIC_TURN_ERROR,
            latencyMs: Date.now() - startedAt,
            signal,
          });
        }
      }),
    );
  }

  async recordTurn({ id = randomUUID(), discussionId, model, alias, round, phase, content, error, latencyMs, mode, signal, status, replace = false }) {
    if (this.isStopped(discussionId, signal)) return null;
    const refrained = !error && round > 0 && (
      mode === "regular" ? isRegularRefrainResponse(content) : isAuditableRefrainResponse(content)
    );
    const payload = error
      ? {}
      : refrained
        ? mode === "regular"
          ? regularTurnPayloadSchema.parse({ text: "", refrained: true })
          : turnPayloadSchema.parse({ refrained: true })
      : mode === "regular"
        ? regularTurnPayloadSchema.parse({ text: content })
        : parseAuditablePayload(content, model, round);

    const turn = {
      id,
      discussionId,
      model,
      alias,
      round,
      phase,
      status: status ?? (error ? "failed" : "completed"),
      content: refrained ? "" : content,
      payload,
      latencyMs,
      error: error ?? null,
      createdAt: new Date().toISOString(),
    };

    if (replace) await this.store.updateTurn(id, turn);
    else await this.store.addTurn(turn);
    await this.store.addEvent(discussionId, "turn_completed", { turn });
    return turn;
  }

  async completeParticipant({ discussion, model, messages, round, phase, signal, onDelta }) {
    return runWithTimeout(
      (attemptSignal) => this.completeParticipantAttempt({ discussion, model, messages, round, phase, signal: attemptSignal, onDelta }),
      { signal, timeoutMs: this.participantTimeoutMs, message: "Model response timed out." },
    );
  }

  async completeParticipantAttempt({ discussion, model, messages, round, phase, signal, onDelta }) {
    assertPromptFits(messages, discussion.mode);
    const responseFormat = discussion.mode === "auditable" ? participantResponseFormat : undefined;
    let content;
    try {
      content = await this.requestParticipantContent({ discussion, model, messages, round, phase, responseFormat, signal, onDelta });
    } catch (error) {
      if (!responseFormat || !isUnsupportedStructuredOutputError(error)) throw error;
      logAuditableError("provider rejected strict structured outputs; using application validation", error, {
        discussionId: discussion.id,
        model,
        round,
      });
      content = await this.requestParticipantContent({ discussion, model, messages, round, phase, responseFormat: undefined, signal, onDelta });
    }
    if (discussion.mode === "regular") return content;
    return this.validateOrRepairAuditableContent({ discussion, model, messages, content, round, signal });
  }

  async createBriefWithRetry({ discussion, turns, briefStream, signal }) {
    let activeAttempt = 0;
    let lastError;
    for (let attempt = 1; attempt <= this.summaryMaxAttempts; attempt += 1) {
      activeAttempt = attempt;
      try {
        return await runWithTimeout(
          (attemptSignal) => this.organizer.createBrief({
            discussion,
            turns,
            signal: attemptSignal,
            onToolEvent: this.createToolEventHandler(discussion, {
              model: config.organizerModel,
              round: null,
              phase: "organizer",
            }),
            onDelta: (delta) => {
              if (activeAttempt === attempt) this.appendBriefDelta(discussion, briefStream, delta);
            },
          }),
          { signal, timeoutMs: this.summaryTimeoutMs, message: "Summary generation timed out." },
        );
      } catch (error) {
        this.throwIfStopped(discussion.id, signal);
        lastError = error;
        logAuditableError("organizer brief attempt failed", error, { discussionId: discussion.id, attempt });
        activeAttempt += 1;
        if (attempt < this.summaryMaxAttempts) {
          briefStream.rawContent = "";
          briefStream.content = "";
          briefStream.status = "retrying";
          await this.store.addEvent(discussion.id, "brief_retrying", {
            attempt: attempt + 1,
            maxAttempts: this.summaryMaxAttempts,
          });
        }
      }
    }

    logAuditableError("organizer brief failed", lastError, { discussionId: discussion.id });
    await this.store.addEvent(discussion.id, "brief_fallback", {
      error: discussion.mode === "auditable"
        ? "An error occurred while generating the auditable summary."
        : "The final summary could not be generated. Completed council responses remain available above.",
    });
    return discussion.mode === "auditable"
      ? fallbackBriefFromTurns({ turns })
      : fallbackRegularBrief(this.summaryMaxAttempts);
  }

  async requestParticipantContent({ discussion, model, messages, round, phase, responseFormat, signal, onDelta }) {
    if (discussion.tools?.internet) {
      return this.toolCallingService.stream({
        model,
        messages,
        mode: discussion.mode,
        responseFormat,
        signal,
        onToolEvent: this.createToolEventHandler(discussion, { model, round, phase }),
        onDelta,
      });
    }
    return discussion.mode === "regular"
      ? (this.meshGateway.streamText?.bind(this.meshGateway) ?? this.meshGateway.completeText.bind(this.meshGateway))({ model, messages, mode: discussion.mode, signal, onDelta })
      : (this.meshGateway.streamJson?.bind(this.meshGateway) ?? this.meshGateway.completeJson.bind(this.meshGateway))({ model, messages, responseFormat, mode: discussion.mode, signal, onDelta });
  }

  async validateOrRepairAuditableContent({ discussion, model, messages, content, round, signal }) {
    const firstAttempt = parseAuditableWireContent(content, round);
    if (firstAttempt.success) return content;

    logAuditableError("participant schema repair requested", firstAttempt.error, {
      discussionId: discussion.id,
      model,
      round,
    });
    const repairMessages = [
      ...messages,
      { role: "assistant", content },
      {
        role: "user",
        content: [
          "Your previous response did not match the required JSON schema.",
          "Return one corrected JSON object only. Preserve the substantive position and claims. Do not add commentary or markdown.",
          round === 0 ? "This is the mandatory opening round, so refrained must be false." : "Use refrained=true only if no useful contribution remains.",
          `Validation error: ${firstAttempt.error.message}`,
        ].join("\n"),
      },
    ];
    assertPromptFits(repairMessages, discussion.mode);
    let repair;
    try {
      repair = await this.meshGateway.completeJson({
        model,
        messages: repairMessages,
        responseFormat: participantResponseFormat,
        mode: discussion.mode,
        signal,
      });
    } catch (error) {
      if (!isUnsupportedStructuredOutputError(error)) throw error;
      logAuditableError("provider rejected strict repair schema; using application validation", error, {
        discussionId: discussion.id,
        model,
        round,
      });
      repair = await this.meshGateway.completeJson({
        model,
        messages: repairMessages,
        mode: discussion.mode,
        signal,
      });
    }
    const repairedAttempt = parseAuditableWireContent(repair, round);
    if (!repairedAttempt.success) {
      throw new Error(`Participant returned invalid structured output after repair: ${repairedAttempt.error.message}`);
    }
    return repair;
  }

  startTurnStream({ discussion, model, alias, round, phase, id = randomUUID() }) {
    const draft = {
      id,
      discussionId: discussion.id,
      model,
      alias,
      round,
      phase,
      mode: discussion.mode,
      rawContent: "",
      visibleContent: "",
      status: "streaming",
      startedAt: new Date().toISOString(),
    };
    const streams = this.activeTurnStreams.get(discussion.id) ?? new Map();
    streams.set(draft.id, draft);
    this.activeTurnStreams.set(discussion.id, streams);
    this.publishEvent(discussion.id, "turn_started", { turn: publicLiveTurn(draft) });
    return draft;
  }

  appendTurnDelta(discussion, draft, delta) {
    if (!draft || !delta || this.isStopped(discussion.id)) return;
    draft.rawContent += delta;
    const nextVisible = discussion.mode === "regular"
      ? refrainSafeContent(draft.rawContent)
      : extractStreamingJsonString(draft.rawContent, "position");
    const visibleDelta = nextVisible.slice(draft.visibleContent.length);
    draft.visibleContent = nextVisible;
    if (visibleDelta) this.publishEvent(discussion.id, "turn_delta", { turnId: draft.id, delta: visibleDelta });
  }

  async finishTurnStream({ discussion, draft, content, error, latencyMs, signal, replace = false }) {
    if (!draft || this.isStopped(discussion.id, signal)) return null;
    this.activeTurnStreams.get(discussion.id)?.delete(draft.id);
    return this.recordTurn({
      id: draft.id,
      discussionId: discussion.id,
      model: draft.model,
      alias: draft.alias,
      round: draft.round,
      phase: draft.phase,
      content: content ?? draft.rawContent,
      error,
      latencyMs,
      mode: discussion.mode,
      signal,
      replace,
    });
  }

  startBriefStream(discussion) {
    const draft = {
      discussionId: discussion.id,
      mode: discussion.mode,
      rawContent: "",
      content: "",
      status: "streaming",
    };
    this.activeBriefStreams.set(discussion.id, draft);
    this.publishEvent(discussion.id, "brief_started", { brief: publicLiveBrief(draft) });
    return draft;
  }

  appendBriefDelta(discussion, draft, delta) {
    if (!delta || this.isStopped(discussion.id)) return;
    draft.rawContent += delta;
    const nextVisible = discussion.mode === "regular"
      ? draft.rawContent
      : extractStreamingJsonString(draft.rawContent, "outcome");
    const visibleDelta = nextVisible.slice(draft.content.length);
    draft.content = nextVisible;
    if (visibleDelta) this.publishEvent(discussion.id, "brief_delta", { delta: visibleDelta });
  }

  async persistStoppedStreams(discussion) {
    const streams = this.activeTurnStreams.get(discussion.id);
    if (discussion.mode === "regular" && streams) {
      for (const draft of streams.values()) {
        const content = refrainSafeContent(draft.rawContent);
        if (!content.trim()) continue;
        const turn = {
          id: draft.id,
          discussionId: discussion.id,
          model: draft.model,
          alias: draft.alias,
          round: draft.round,
          phase: draft.phase,
          status: "stopped",
          content,
          payload: regularTurnPayloadSchema.parse({ text: content }),
          latencyMs: Date.now() - new Date(draft.startedAt).getTime(),
          error: null,
          createdAt: draft.startedAt,
        };
        await this.store.addTurn(turn);
        await this.store.addEvent(discussion.id, "turn_completed", { turn });
      }
    }
    this.activeTurnStreams.delete(discussion.id);

    const briefDraft = this.activeBriefStreams.get(discussion.id);
    if (discussion.mode === "regular" && briefDraft?.content.trim()) {
      const briefPayload = stoppedBrief(briefDraft.content);
      const brief = await this.store.saveBrief(discussion.id, "stopped", briefPayload);
      await this.store.addEvent(discussion.id, "brief_completed", { brief });
    }
    this.activeBriefStreams.delete(discussion.id);
  }

  publishEvent(discussionId, type, payload) {
    return this.store.publishEvent?.(discussionId, type, payload) ?? null;
  }

  cleanupStoppedRun(discussionId) {
    if (!this.settledStoppedRuns.has(discussionId)) return;
    if (this.activeTurnStreams.has(discussionId) || this.activeBriefStreams.has(discussionId)) return;
    this.settledStoppedRuns.delete(discussionId);
    this.stoppedDiscussionIds.delete(discussionId);
  }

  createToolEventHandler(discussion, context) {
    return (type, payload) => {
      if (this.isStopped(discussion.id)) return null;
      return this.store.addEvent(discussion.id, type, { ...context, ...payload });
    };
  }

  async failDiscussion(discussionId, error) {
    if (this.stoppedDiscussionIds.has(discussionId)) return;
    const message = compactError(error);
    const discussion = await this.store.getDiscussion(discussionId);
    if (!discussion) return;
    if (message === "This operation was aborted" || message === "The operation was aborted") {
      if (discussion?.status !== "cancelled") {
        await this.store.updateDiscussion(discussionId, { status: "cancelled" });
        await this.store.addEvent(discussionId, "discussion_cancelled", {});
      }
      return;
    }

    logAuditableError("discussion failed", error, { discussionId });
    await this.store.updateDiscussion(discussionId, { status: "failed", error: PUBLIC_DISCUSSION_ERROR });
    await this.store.addEvent(discussionId, "discussion_failed", { error: PUBLIC_DISCUSSION_ERROR });
  }

  isStopped(discussionId, signal) {
    return Boolean(signal?.aborted || this.stoppedDiscussionIds.has(discussionId));
  }

  throwIfStopped(discussionId, signal) {
    if (this.isStopped(discussionId, signal)) {
      throw new Error("This operation was aborted");
    }
  }
}

async function runWithTimeout(operation, { signal, timeoutMs, message }) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return operation(signal);
  if (signal?.aborted) throw new Error("This operation was aborted");

  const controller = new AbortController();
  let timeout;
  let removeParentAbort = () => {};
  const timeoutPromise = new Promise((_, reject) => {
    timeout = setTimeout(() => {
      controller.abort();
      const error = new Error(message);
      error.code = "REQUEST_TIMEOUT";
      reject(error);
    }, timeoutMs);
  });
  const parentAbortPromise = new Promise((_, reject) => {
    if (!signal) return;
    const abort = () => {
      controller.abort();
      reject(new Error("This operation was aborted"));
    };
    signal.addEventListener("abort", abort, { once: true });
    removeParentAbort = () => signal.removeEventListener("abort", abort);
  });

  try {
    return await Promise.race([
      Promise.resolve().then(() => operation(controller.signal)),
      timeoutPromise,
      parentAbortPromise,
    ]);
  } finally {
    clearTimeout(timeout);
    removeParentAbort();
  }
}

function retryMessages({ discussion, turn, priorTurns }) {
  const internetEnabled = Boolean(discussion.tools?.internet);
  if (turn.round === 0) {
    return discussion.mode === "regular"
      ? buildRegularRoundZeroMessages({
          question: discussion.question,
          context: discussion.context,
          model: shortModelName(turn.model),
          participantCount: discussion.models.length,
          internetEnabled,
        })
      : buildRoundZeroMessages({
          question: discussion.question,
          context: discussion.context,
          alias: shortModelName(turn.model),
          participantCount: discussion.models.length,
          internetEnabled,
        });
  }
  return discussion.mode === "regular"
    ? buildRegularDebateMessages({
        question: discussion.question,
        context: discussion.context,
        model: shortModelName(turn.model),
        participantCount: discussion.models.length,
        round: turn.round,
        remainingRounds: discussion.rounds - turn.round,
        priorTurns,
        internetEnabled,
      })
    : buildCritiqueMessages({
        question: discussion.question,
        context: discussion.context,
        alias: shortModelName(turn.model),
        participantCount: discussion.models.length,
        round: turn.round,
        remainingRounds: discussion.rounds - turn.round,
        ownTurns: priorTurns.filter((row) => row.model === turn.model),
        peerTurns: priorTurns.filter((row) => row.model !== turn.model),
        internetEnabled,
      });
}

function serviceError(message, code, statusCode) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}

function prefixClaimIds(claims, model, round) {
  return claims.map((claim, index) => ({
    ...claim,
    id: `${model.replace(/[^a-z0-9]/gi, "_")}_r${round}_${claim.id || index + 1}`,
  }));
}

function parseAuditablePayload(content, model, round) {
  const result = parseJsonResult(content);
  if (!result.success || !result.value || typeof result.value !== "object" || Array.isArray(result.value)) {
    throw result.error ?? new Error("Participant returned invalid JSON.");
  }
  const parsed = result.value;
  return turnPayloadSchema.parse({
    ...normalizeAuditablePayload(parsed),
    claims: prefixClaimIds(normalizeClaims(parsed.claims), model, round),
  });
}

function parseAuditableWireContent(content, round) {
  if (round > 0 && isRefrainResponse(content)) {
    return { success: true, value: { refrained: true } };
  }
  const parsed = parseJsonResult(content);
  if (!parsed.success) return parsed;
  const validated = auditableParticipantWireSchema.safeParse(parsed.value);
  if (!validated.success) return { success: false, error: validated.error };
  if (round === 0 && validated.data.refrained) {
    return { success: false, error: new Error("Opening-round responses cannot refrain.") };
  }
  return { success: true, value: validated.data };
}

function isAuditableRefrainResponse(content) {
  if (isRefrainResponse(content)) return true;
  const parsed = parseJsonResult(content);
  return Boolean(parsed.success && parsed.value?.refrained === true);
}

function normalizeAuditablePayload(payload) {
  const normalized = { ...payload };
  for (const field of ["position", "strongestDisagreement", "retainedDissent", "newInsight", "changeReason"]) {
    normalized[field] = normalizeModelText(payload[field]);
  }
  for (const field of ["assumptions", "uncertainties", "risks", "openQuestions", "challengedClaimIds"]) {
    normalized[field] = normalizeModelTextArray(payload[field]);
  }
  normalized.refrained = payload.refrained === true;
  normalized.changedPosition = typeof payload.changedPosition === "boolean" ? payload.changedPosition : false;
  return normalized;
}

function normalizeClaims(claims) {
  if (!Array.isArray(claims)) return [];
  return claims.flatMap((claim, index) => {
    if (!claim || typeof claim !== "object") return [];
    const text = normalizeModelText(claim.text);
    if (!text) return [];
    return [{
      id: normalizeModelText(claim.id) || String(index + 1),
      text,
      confidence: ["low", "medium", "high"].includes(claim.confidence) ? claim.confidence : "medium",
    }];
  });
}

function normalizeModelTextArray(value) {
  if (!Array.isArray(value)) return value == null ? [] : [normalizeModelText(value)].filter(Boolean);
  return value.map(normalizeModelText).filter(Boolean);
}

function normalizeModelText(value) {
  if (typeof value === "string") return value.trim();
  if (value == null) return "";
  if (typeof value !== "object") return String(value);
  for (const key of ["text", "description", "summary", "claim", "question", "id"]) {
    if (typeof value[key] === "string" && value[key].trim()) return value[key].trim();
  }
  return "";
}

function logAuditableError(message, error, context) {
  console.error(`[council] ${message}`, context, error);
}

function isUnsupportedStructuredOutputError(error) {
  return /(?:response.?format|json.?schema|structured output).*(?:unsupported|not supported|invalid)|(?:unsupported|not supported).*(?:response.?format|json.?schema|structured output)/i
    .test(compactError(error));
}

function isSpokenTurn(turn) {
  return turn.status === "completed" && !turn.payload?.refrained;
}

function didAllAgentsRefrain(turns, modelCount) {
  return turns.length === modelCount && turns.every((turn) => turn?.status === "completed" && turn.payload?.refrained);
}

function annotateEarlyCompletion(brief, completionReason, endedAtRound, mode) {
  if (mode === "regular" || completionReason !== "all_agents_refrained") return brief;
  const note = `Debate ended early in round ${endedAtRound} because every agent refrained from speaking.`;
  return { ...brief, outcome: [note, brief.outcome].filter(Boolean).join("\n\n") };
}

function publicLiveTurn(draft) {
  return {
    id: draft.id,
    discussionId: draft.discussionId,
    model: draft.model,
    alias: draft.alias,
    round: draft.round,
    phase: draft.phase,
    status: "streaming",
    content: draft.visibleContent,
    payload: {},
    latencyMs: null,
    error: null,
    createdAt: draft.startedAt,
  };
}

function publicLiveBrief(draft) {
  return {
    discussionId: draft.discussionId,
    mode: draft.mode,
    content: draft.content,
    status: draft.status,
    ...(draft.attempt ? { attempt: draft.attempt } : {}),
    ...(draft.maxAttempts ? { maxAttempts: draft.maxAttempts } : {}),
  };
}

export function extractStreamingJsonString(content, field) {
  const fieldPattern = new RegExp(`"${escapeRegExp(field)}"\\s*:\\s*"`);
  const match = fieldPattern.exec(content);
  if (!match) return "";

  let value = "";
  for (let index = match.index + match[0].length; index < content.length; index += 1) {
    const character = content[index];
    if (character === '"') break;
    if (character !== "\\") {
      value += character;
      continue;
    }

    const escape = content[index + 1];
    if (!escape) break;
    if (escape === "u") {
      const codePoint = content.slice(index + 2, index + 6);
      if (!/^[0-9a-f]{4}$/i.test(codePoint)) break;
      value += String.fromCharCode(Number.parseInt(codePoint, 16));
      index += 5;
      continue;
    }
    const escapedCharacters = {
      '"': '"',
      "\\": "\\",
      "/": "/",
      b: "\b",
      f: "\f",
      n: "\n",
      r: "\r",
      t: "\t",
    };
    if (!(escape in escapedCharacters)) break;
    value += escapedCharacters[escape];
    index += 1;
  }
  return value;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function refrainSafeContent(content) {
  const candidate = content.trimStart();
  const upperCandidate = candidate.toUpperCase();
  if (REFRAIN_TOKEN.startsWith(upperCandidate)) return "";
  if (upperCandidate.startsWith(REFRAIN_TOKEN)) {
    const suffix = candidate.slice(REFRAIN_TOKEN.length);
    if (suffix === "" || /^\s/.test(suffix)) return "";
  }
  return content;
}

function stoppedBrief(outcome) {
  return {
    outcome,
    agreements: [],
    disagreements: [],
    tradeOffs: [],
    assumptions: [],
    unresolvedQuestions: [],
    opinionChanges: [],
    invalidItems: [],
  };
}
