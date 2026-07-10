import { createConversationSchema, createDiscussionSchema, createExchangeSchema, CURATED_MODELS } from "../../../shared/contracts.js";

export async function discussionRoutes(app, { store, orchestrator, persistentStore = null, persistentOrchestrator = null }) {
  function servicesFor(request, reply) {
    const user = request.auth ?? null;
    if (!user) return { store, orchestrator, user: null };
    if (!persistentStore || !persistentOrchestrator) {
      reply.code(503);
      return null;
    }
    return { store: persistentStore, orchestrator: persistentOrchestrator, user };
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
  }));

  app.post("/discussions", async (request, reply) => {
    const services = servicesFor(request, reply);
    if (!services) return { error: "Saved chats are unavailable" };
    const payload = createDiscussionSchema.parse(request.body);
    const discussion = await services.orchestrator.create({ ...payload, userId: services.user?.id ?? null });
    reply.code(201);
    return { discussion };
  });

  app.post("/conversations", async (request, reply) => {
    const services = servicesFor(request, reply);
    if (!services) return { error: "Saved chats are unavailable" };
    const payload = createConversationSchema.parse(request.body);
    const conversation = await services.orchestrator.createConversation({
      mode: payload.mode,
      context: payload.context,
      userId: services.user?.id ?? null,
    });
    reply.code(201);
    return { conversation, exchanges: [] };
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

  app.post("/conversations/:id/exchanges", async (request, reply) => {
    const owned = await ownedConversation(request, reply);
    if (!owned) return { error: "Conversation not found" };
    const payload = createExchangeSchema.parse(request.body);
    const discussion = await owned.orchestrator.createExchange({
      conversationId: request.params.id,
      question: payload.question,
      context: payload.context,
      models: payload.models,
      rounds: payload.rounds,
      tools: payload.tools,
    });
    reply.code(201);
    return { discussion, conversation: await owned.store.conversationSnapshot(request.params.id) };
  });

  app.get("/conversations/active/:mode", async (request, reply) => {
    const services = servicesFor(request, reply);
    if (!services) return { error: "Saved chats are unavailable" };
    if (!services.user) {
      reply.code(401);
      return { error: "Login required" };
    }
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
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });

    const send = (event) => {
      reply.raw.write(`id: ${event.id}\n`);
      reply.raw.write(`event: ${event.type}\n`);
      reply.raw.write(`data: ${JSON.stringify(event.payload)}\n\n`);
    };

    for (const event of await selectedStore.listEvents(discussion.id, lastEventId)) {
      send(event);
    }

    const heartbeat = setInterval(() => {
      reply.raw.write(`event: ping\ndata: {}\n\n`);
    }, 15_000);

    const unsubscribe = selectedStore.onEvent(discussion.id, send);
    request.raw.on("close", () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  app.post("/discussions/:id/cancel", async (request, reply) => {
    const owned = await ownedDiscussion(request, reply);
    if (!owned) return { error: "Discussion not found" };
    await owned.orchestrator.cancel(owned.discussion.id);
    return { ok: true, snapshot: await owned.store.snapshot(owned.discussion.id) };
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
