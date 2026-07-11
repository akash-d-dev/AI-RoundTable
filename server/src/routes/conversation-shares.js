import { randomUUID } from "node:crypto";
import { config } from "../config.js";
import {
  createConversationShareToken,
  createConversationShareTokenCodec,
  createPublicConversationSnapshot,
  digestConversationShareToken,
} from "../services/conversation-sharing.js";

const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export async function conversationShareRoutes(app, { persistentStore }) {
  const tokenCodec = createConversationShareTokenCodec(config.sessionSecret);

  function loginRequired(reply) {
    reply.code(401);
    return {
      error: "Login required.",
      code: "LOGIN_REQUIRED",
      loginUrl: "/api/auth/google",
    };
  }

  function unavailable(reply) {
    reply.code(503);
    return { error: "Saved chats are unavailable" };
  }

  async function ownedConversation(request, reply) {
    if (!request.auth) return { error: loginRequired(reply) };
    if (!persistentStore) return { error: unavailable(reply) };
    const conversation = await persistentStore.getConversationForUser(request.params.id, request.auth.id);
    if (!conversation) {
      reply.code(404);
      return { error: { error: "Conversation not found" } };
    }
    return { conversation };
  }

  function shareResponse(share, token) {
    return {
      share: {
        active: true,
        url: `/share/${token}`,
        createdAt: share.createdAt,
        updatedAt: share.updatedAt,
      },
    };
  }

  app.get("/conversations/:id/share", async (request, reply) => {
    const owned = await ownedConversation(request, reply);
    if (owned.error) return owned.error;
    const share = await persistentStore.getConversationShareByConversation(request.params.id);
    if (!share || share.revokedAt) return { share: { active: false } };
    return shareResponse(share, tokenCodec.decrypt(share.tokenCiphertext));
  });

  app.post("/conversations/:id/share", async (request, reply) => {
    const owned = await ownedConversation(request, reply);
    if (owned.error) return owned.error;
    const existing = await persistentStore.getConversationShareByConversation(request.params.id);
    if (existing && !existing.revokedAt) {
      return shareResponse(existing, tokenCodec.decrypt(existing.tokenCiphertext));
    }

    const snapshot = createPublicConversationSnapshot(
      await persistentStore.conversationSnapshotForUser(request.params.id, request.auth.id),
    );
    const token = createConversationShareToken();
    const share = await persistentStore.saveConversationShare({
      id: randomUUID(),
      conversationId: request.params.id,
      tokenDigest: digestConversationShareToken(token),
      tokenCiphertext: tokenCodec.encrypt(token),
      snapshot,
    });
    reply.code(201);
    return shareResponse(share, token);
  });

  app.put("/conversations/:id/share", async (request, reply) => {
    const owned = await ownedConversation(request, reply);
    if (owned.error) return owned.error;
    const existing = await persistentStore.getConversationShareByConversation(request.params.id);
    if (!existing || existing.revokedAt) {
      reply.code(404);
      return { error: "Shared link not found" };
    }
    const snapshot = createPublicConversationSnapshot(
      await persistentStore.conversationSnapshotForUser(request.params.id, request.auth.id),
    );
    const share = await persistentStore.updateConversationShareSnapshot(request.params.id, snapshot);
    return shareResponse(share, tokenCodec.decrypt(share.tokenCiphertext));
  });

  app.delete("/conversations/:id/share", async (request, reply) => {
    const owned = await ownedConversation(request, reply);
    if (owned.error) return owned.error;
    await persistentStore.revokeConversationShare(request.params.id);
    return { ok: true };
  });

  app.get("/shared-conversations/:token", async (request, reply) => {
    reply
      .header("Cache-Control", "private, no-store")
      .header("Referrer-Policy", "no-referrer")
      .header("X-Robots-Tag", "noindex, nofollow");
    const token = request.params.token;
    if (!persistentStore || !SHARE_TOKEN_PATTERN.test(token)) {
      reply.code(404);
      return { error: "Shared chat not found" };
    }
    const share = await persistentStore.getActiveConversationShareByTokenDigest(
      digestConversationShareToken(token),
    );
    if (!share) {
      reply.code(404);
      return { error: "Shared chat not found" };
    }
    return { snapshot: share.snapshot, sharedAt: share.updatedAt };
  });
}
