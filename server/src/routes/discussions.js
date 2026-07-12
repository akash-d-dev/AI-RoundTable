import {
  createConversationSchema,
  createDiscussionSchema,
  createExchangeSchema,
  CURATED_MODELS,
  listConversationsQuerySchema,
  renameConversationSchema,
  startConversationSchema,
  SUMMARIZER_MODEL,
} from "../../../shared/contracts.js";
import { modelProvider, shortModelName } from "../../../shared/model-labels.js";
import { config } from "../config.js";
import { calculateMeshHits, GuestAccessError } from "../services/guest-access.js";
import { guestAccessErrorPayload, guestAccessUnavailable } from "./access.js";

export async function discussionRoutes(app, {
  store,
  orchestrator,
  persistentStore = null,
  persistentOrchestrator = null,
  guestAccessService = null,
}) {
  function servicesFor(request, reply) {
    const user = request.auth ?? null;
    if (!user) return { store, orchestrator, user: null };
    if (!persistentStore || !persistentOrchestrator) {
      reply.code(503);
      return null;
    }
    return { store: persistentStore, orchestrator: persistentOrchestrator, user };
  }

  function loginRequired(reply) {
    reply.code(401);
    return {
      error: "Login required.",
      code: "LOGIN_REQUIRED",
      loginUrl: "/api/auth/google",
    };
  }

  async function admitRun(request, reply, { mode, tools, models, rounds }) {
    if (request.auth) return { ok: true, reservation: null };
    if (mode !== "regular" || tools?.internet) {
      return { ok: false, body: loginRequired(reply) };
    }
    if (!guestAccessService) {
      reply.code(503);
      return { ok: false, body: guestAccessUnavailable() };
    }

    try {
      return {
        ok: true,
        reservation: await guestAccessService.reserve(request, calculateMeshHits(models, rounds)),
      };
    } catch (error) {
      if (!(error instanceof GuestAccessError)) throw error;
      reply.code(error.statusCode);
      return { ok: false, body: guestAccessErrorPayload(error) };
    }
  }

  async function releaseReservation(reservation, request) {
    if (!reservation || !guestAccessService) return;
    try {
      await guestAccessService.release(reservation.ipHash, reservation.required);
    } catch (error) {
      request.log.error({ err: error }, "Failed to release unused guest quota reservation");
    }
  }

  function publicQuota(reservation) {
    if (!reservation) return null;
    const { limit, used, remaining, required } = reservation;
    return { limit, used, remaining, required, unit: "mesh_hits" };
  }

  async function ownedConversation(request, reply) {
    const services = servicesFor(request, reply);
    if (!services) return null;
    const conversation = await services.store.getConversation(request.params.id);
    if (!conversation || (services.user && conversation.userId !== services.user.id)) {
      reply.code(404);
      return null;
    }
    return { ...services, conversation };
  }

  async function ownedDiscussion(request, reply) {
    const services = servicesFor(request, reply);
    if (!services) return null;
    const discussion = await services.store.getDiscussion(request.params.id);
    if (!discussion || (services.user && discussion.userId !== services.user.id)) {
      reply.code(404);
      return null;
    }
    return { ...services, discussion };
  }

  app.get("/models", async () => ({
    models: CURATED_MODELS,
    summarizer: config.organizerModel === SUMMARIZER_MODEL.id
      ? SUMMARIZER_MODEL
      : {
          id: config.organizerModel,
          label: shortModelName(config.organizerModel),
          provider: modelProvider(config.organizerModel),
          roleHint: "Final debate summarizer",
        },
    executionMode: config.meshCompareDemo ? "compare-demo" : "standard",
  }));

  app.post("/discussions", async (request, reply) => {
    const payload = createDiscussionSchema.parse(request.body);
    const admission = await admitRun(request, reply, payload);
    if (!admission.ok) return admission.body;
    const services = servicesFor(request, reply);
    if (!services) {
      await releaseReservation(admission.reservation, request);
      return { error: "Saved chats are unavailable" };
    }
    let discussionScheduled = false;
    try {
      const discussion = await services.orchestrator.create({ ...payload, userId: services.user?.id ?? null });
      discussionScheduled = true;
      reply.code(201);
      return { discussion, quota: publicQuota(admission.reservation) };
    } catch (error) {
      if (!discussionScheduled) await releaseReservation(admission.reservation, request);
      throw error;
    }
  });

  app.get("/conversations", async (request, reply) => {
    if (!request.auth) return loginRequired(reply);
    const services = servicesFor(request, reply);
    if (!services) return { error: "Saved chats are unavailable" };
    const query = listConversationsQuerySchema.parse(request.query ?? {});
    try {
      return await services.store.listConversationsForUser(request.auth.id, query);
    } catch (error) {
      if (error.code !== "INVALID_CONVERSATION_CURSOR") throw error;
      reply.code(400);
      return { error: "Invalid conversation cursor.", code: error.code };
    }
  });

  app.post("/conversations", async (request, reply) => {
    const payload = createConversationSchema.parse(request.body);
    if (!request.auth && payload.mode !== "regular") return loginRequired(reply);
    const services = servicesFor(request, reply);
    if (!services) return { error: "Saved chats are unavailable" };
    const conversation = await services.orchestrator.createConversation({
      mode: payload.mode,
      context: payload.context,
      userId: services.user?.id ?? null,
    });
    reply.code(201);
    return { conversation, exchanges: [] };
  });

  app.post("/conversations/start", async (request, reply) => {
    const payload = startConversationSchema.parse(request.body);
    const admission = await admitRun(request, reply, payload);
    if (!admission.ok) return admission.body;
    const services = servicesFor(request, reply);
    if (!services) {
      await releaseReservation(admission.reservation, request);
      return { error: "Saved chats are unavailable" };
    }

    let conversation = null;
    let discussionScheduled = false;
    try {
      conversation = await services.orchestrator.createConversation({
        mode: payload.mode,
        context: payload.context,
        userId: services.user?.id ?? null,
      });
      const discussion = await services.orchestrator.createExchange({
        conversationId: conversation.id,
        question: payload.question,
        context: payload.context,
        models: payload.models,
        rounds: payload.rounds,
        tools: payload.tools,
      });
      if (!discussion) throw new Error("Conversation could not be started.");
      discussionScheduled = true;
      reply.code(201);
      return {
        discussion,
        conversation: await services.store.conversationSnapshot(conversation.id),
        quota: publicQuota(admission.reservation),
      };
    } catch (error) {
      if (!discussionScheduled) {
        if (conversation) await services.store.deleteConversation(conversation.id).catch(() => null);
        await releaseReservation(admission.reservation, request);
      }
      throw error;
    }
  });

  app.get("/conversations/:id", async (request, reply) => {
    const owned = await ownedConversation(request, reply);
    if (!owned) return { error: "Conversation not found" };
    const snapshot = await owned.store.conversationSnapshot(request.params.id);
    if (!snapshot) {
      reply.code(404);
      return { error: "Conversation not found" };
    }
    return snapshot;
  });

  app.patch("/conversations/:id", async (request, reply) => {
    if (!request.auth) return loginRequired(reply);
    if (!persistentStore) {
      reply.code(503);
      return { error: "Saved chats are unavailable" };
    }
    const payload = renameConversationSchema.parse(request.body);
    const conversation = await persistentStore.getConversationForUser(request.params.id, request.auth.id);
    if (!conversation) {
      reply.code(404);
      return { error: "Conversation not found" };
    }
    const updated = await persistentStore.updateConversation(request.params.id, { title: payload.title });
    return { conversation: updated };
  });

  app.post("/conversations/:id/exchanges", async (request, reply) => {
    const owned = await ownedConversation(request, reply);
    if (!owned) return { error: "Conversation not found" };
    const payload = createExchangeSchema.parse(request.body);
    const admission = await admitRun(request, reply, { ...payload, mode: owned.conversation.mode });
    if (!admission.ok) return admission.body;
    let discussionScheduled = false;
    try {
      const discussion = await owned.orchestrator.createExchange({
        conversationId: request.params.id,
        question: payload.question,
        context: payload.context,
        models: payload.models,
        rounds: payload.rounds,
        tools: payload.tools,
      });
      if (!discussion) throw new Error("Conversation not found");
      discussionScheduled = true;
      reply.code(201);
      return {
        discussion,
        conversation: await owned.store.conversationSnapshot(request.params.id),
        quota: publicQuota(admission.reservation),
      };
    } catch (error) {
      if (!discussionScheduled) await releaseReservation(admission.reservation, request);
      throw error;
    }
  });

  app.get("/conversations/active/:mode", async (request, reply) => {
    const services = servicesFor(request, reply);
    if (!services) return { error: "Saved chats are unavailable" };
    if (!services.user) return loginRequired(reply);
    if (!["regular", "auditable"].includes(request.params.mode)) {
      reply.code(400);
      return { error: "Invalid mode" };
    }
    const conversation = await services.store.findActiveConversationByUserAndMode(services.user.id, request.params.mode);
    if (!conversation) {
      reply.code(404);
      return { error: "Conversation not found" };
    }
    return services.store.conversationSnapshot(conversation.id);
  });

  app.get("/discussions/:id", async (request, reply) => {
    const owned = await ownedDiscussion(request, reply);
    if (!owned) return { error: "Discussion not found" };
    const snapshot = await owned.store.snapshot(request.params.id);
    if (!snapshot) {
      reply.code(404);
      return { error: "Discussion not found" };
    }
    return snapshot;
  });

  app.get("/discussions/:id/events", async (request, reply) => {
    const owned = await ownedDiscussion(request, reply);
    if (!owned) return { error: "Discussion not found" };
    const { store: selectedStore, discussion } = owned;

    const lastEventId = Number(request.headers["last-event-id"] ?? request.query.after ?? 0);
    reply.hijack();
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      ...eventStreamCorsHeaders(request.headers.origin),
    });
    reply.raw.flushHeaders();

    const send = (event) => {
      if (event.id != null) reply.raw.write(`id: ${event.id}\n`);
      reply.raw.write(`event: ${event.type}\n`);
      reply.raw.write(`data: ${JSON.stringify(event.payload)}\n\n`);
    };

    const unsubscribe = selectedStore.onEvent(discussion.id, send);

    for (const event of await selectedStore.listEvents(discussion.id, lastEventId)) {
      send(event);
    }
    send({ id: null, type: "stream_snapshot", payload: owned.orchestrator.liveSnapshot(discussion.id) });

    const heartbeat = setInterval(() => {
      reply.raw.write(`event: ping\ndata: {}\n\n`);
    }, 15_000);

    request.raw.on("close", () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  app.post("/discussions/:id/cancel", async (request, reply) => {
    const owned = await ownedDiscussion(request, reply);
    if (!owned) return { error: "Discussion not found" };
    const result = await owned.orchestrator.cancel(owned.discussion.id);
    return result;
  });

  app.post("/discussions/:id/turns/:turnId/retry", async (request, reply) => {
    const owned = await ownedDiscussion(request, reply);
    if (!owned) return { error: "Discussion not found" };
    const turn = await owned.store.getTurn(request.params.turnId);
    if (!turn || turn.discussionId !== owned.discussion.id) {
      reply.code(404);
      return { error: "Model response not found", code: "TURN_NOT_FOUND" };
    }
    if (!owned.discussion.conversationId || owned.discussion.status !== "completed" || turn.status !== "failed") {
      reply.code(409);
      return { error: "Only failed responses from completed discussions can be retried.", code: "TURN_NOT_RETRYABLE" };
    }
    const admission = await admitRun(request, reply, {
      mode: owned.discussion.mode,
      tools: owned.discussion.tools,
      models: [turn.model],
      rounds: 0,
    });
    if (!admission.ok) return admission.body;
    try {
      const conversation = await owned.orchestrator.retryTurn(owned.discussion.id, turn.id);
      return { conversation, quota: publicQuota(admission.reservation) };
    } catch (error) {
      if (!error.statusCode) throw error;
      reply.code(error.statusCode);
      return { error: error.message, code: error.code };
    }
  });

  app.post("/conversations/:id/compact", async (request, reply) => {
    if (!request.auth) return loginRequired(reply);
    const owned = await ownedConversation(request, reply);
    if (!owned) return { error: "Conversation not found" };
    try {
      return await owned.orchestrator.compactConversation(request.params.id, request.raw.signal);
    } catch (error) {
      if (!error.statusCode) throw error;
      reply.code(error.statusCode);
      return { error: error.message, code: error.code };
    }
  });

  app.delete("/conversations/:id", async (request, reply) => {
    if (!request.auth) return loginRequired(reply);
    if (!persistentStore) {
      reply.code(503);
      return { error: "Saved chats are unavailable" };
    }
    const deleted = await persistentStore.deleteConversationForUser(request.params.id, request.auth.id);
    if (!deleted) {
      reply.code(404);
      return { error: "Conversation not found" };
    }
    return { ok: true };
  });

  app.delete("/discussions/:id", async (request) => {
    const services = request.auth && persistentStore ? { store: persistentStore } : { store };
    const discussion = await services.store.getDiscussion(request.params.id);
    if (discussion && (!request.auth || discussion.userId === request.auth.id)) {
      await services.store.deleteDiscussion(request.params.id);
    }
    return { ok: true };
  });
}

export function eventStreamCorsHeaders(origin) {
  if (!origin) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    Vary: "Origin",
  };
}
