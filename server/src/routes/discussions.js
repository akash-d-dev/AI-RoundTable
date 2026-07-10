import { createConversationSchema, createDiscussionSchema, createExchangeSchema, CURATED_MODELS } from "../../../shared/contracts.js";

export async function discussionRoutes(app, { store, orchestrator }) {
  app.get("/models", async () => ({
    models: CURATED_MODELS,
  }));

  app.post("/discussions", async (request, reply) => {
    const payload = createDiscussionSchema.parse(request.body);
    const discussion = await orchestrator.create(payload);
    reply.code(201);
    return { discussion };
  });

  app.post("/conversations", async (request, reply) => {
    const payload = createConversationSchema.parse(request.body);
    const conversation = await orchestrator.createConversation({ mode: payload.mode, context: payload.context });
    reply.code(201);
    return { conversation, exchanges: [] };
  });

  app.get("/conversations/:id", async (request, reply) => {
    const snapshot = await store.conversationSnapshot(request.params.id);
    if (!snapshot) {
      reply.code(404);
      return { error: "Conversation not found" };
    }
    return snapshot;
  });

  app.post("/conversations/:id/exchanges", async (request, reply) => {
    const payload = createExchangeSchema.parse(request.body);
    const discussion = await orchestrator.createExchange({
      conversationId: request.params.id,
      question: payload.question,
      context: payload.context,
      models: payload.models,
      rounds: payload.rounds,
      tools: payload.tools,
    });
    if (!discussion) {
      reply.code(404);
      return { error: "Conversation not found" };
    }
    reply.code(201);
    return { discussion, conversation: await store.conversationSnapshot(request.params.id) };
  });

  app.get("/discussions/:id", async (request, reply) => {
    const snapshot = await store.snapshot(request.params.id);
    if (!snapshot) {
      reply.code(404);
      return { error: "Discussion not found" };
    }
    return snapshot;
  });

  app.get("/discussions/:id/events", async (request, reply) => {
    const discussion = await store.getDiscussion(request.params.id);
    if (!discussion) {
      reply.code(404);
      return { error: "Discussion not found" };
    }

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

    for (const event of await store.listEvents(discussion.id, lastEventId)) {
      send(event);
    }

    const heartbeat = setInterval(() => {
      reply.raw.write(`event: ping\ndata: {}\n\n`);
    }, 15_000);

    const unsubscribe = store.onEvent(discussion.id, send);
    request.raw.on("close", () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  app.post("/discussions/:id/cancel", async (request, reply) => {
    const discussion = await store.getDiscussion(request.params.id);
    if (!discussion) {
      reply.code(404);
      return { error: "Discussion not found" };
    }
    await orchestrator.cancel(discussion.id);
    return { ok: true, snapshot: await store.snapshot(discussion.id) };
  });

  app.delete("/discussions/:id", async (request) => {
    await store.deleteDiscussion(request.params.id);
    return { ok: true };
  });
}
