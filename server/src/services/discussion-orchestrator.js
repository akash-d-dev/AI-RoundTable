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

const ALIASES = ["Atlas", "Beacon", "Cipher", "Delta", "Echo"];

export class DiscussionOrchestrator {
  constructor({ store, meshGateway, retentionHours }) {
    this.store = store;
    this.meshGateway = meshGateway;
    this.organizer = new OrganizerService(meshGateway);
    this.retentionHours = retentionHours;
    this.abortControllers = new Map();
  }

  async create({ question, context, mode = "auditable", models, rounds }) {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.retentionHours * 60 * 60 * 1000);
    const discussion = {
      id: randomUUID(),
      question,
      context,
      mode,
      models,
      rounds,
      status: "queued",
      error: null,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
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

  async cancel(discussionId) {
    const controller = this.abortControllers.get(discussionId);
    controller?.abort();
    await this.store.updateDiscussion(discussionId, { status: "cancelled" });
    await this.store.addEvent(discussionId, "discussion_cancelled", {});
  }

  async run(discussionId, signal) {
    const discussion = await this.store.getDiscussion(discussionId);
    if (!discussion) return;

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
    const brief = await this.organizer.createBrief({ discussion, turns: successfulTurns, signal });
    await this.store.saveBrief(discussionId, "completed", brief);
    await this.store.addEvent(discussionId, "brief_completed", { brief });
    await this.store.updateDiscussion(discussionId, { status: "completed" });
    await this.store.addEvent(discussionId, "discussion_completed", {});
    this.abortControllers.delete(discussionId);
  }

  async runRoundZero(discussion, signal) {
    const startedAt = Date.now();
    let rows;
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
      rows = discussion.models.map((model) => ({ model, content: "", error: compactError(error) }));
    }

    await Promise.all(
      rows.map((row, index) =>
        this.recordTurn({
          discussionId: discussion.id,
          model: row.model,
          alias: ALIASES[index] ?? `Model ${index + 1}`,
          round: 0,
          phase: "independent",
          content: row.content,
          error: row.error,
          latencyMs: row.latencyMs ?? Date.now() - startedAt,
          mode: discussion.mode,
        }),
      ),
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
              })
            : buildCritiqueMessages({
                question: discussion.question,
                context: discussion.context,
                alias,
                round,
                remainingRounds: discussion.rounds - round,
                ownTurns: completedTurns.filter((turn) => turn.model === model),
                peerTurns: completedTurns.filter((turn) => turn.model !== model),
              });

        try {
          const content =
            discussion.mode === "regular"
              ? await this.meshGateway.completeText({ model, messages, mode: discussion.mode, signal })
              : await this.meshGateway.completeJson({ model, messages, mode: discussion.mode, signal });
          await this.recordTurn({
            discussionId: discussion.id,
            model,
            alias,
            round,
            phase: discussion.mode === "regular" ? "debate" : "critique",
            content,
            latencyMs: Date.now() - startedAt,
            mode: discussion.mode,
          });
        } catch (error) {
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
          });
        }
      }),
    );
  }

  async recordTurn({ discussionId, model, alias, round, phase, content, error, latencyMs, mode }) {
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

  async failDiscussion(discussionId, error) {
    const message = compactError(error);
    if (message === "This operation was aborted" || message === "The operation was aborted") {
      await this.store.updateDiscussion(discussionId, { status: "cancelled" });
      await this.store.addEvent(discussionId, "discussion_cancelled", {});
      return;
    }

    await this.store.updateDiscussion(discussionId, { status: "failed", error: message });
    await this.store.addEvent(discussionId, "discussion_failed", { error: message });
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
