import crypto from "node:crypto";
import { deriveConversationTitle } from "../db/conversation-history.js";

const ACTIVE_DISCUSSION_STATUSES = new Set(["submitting", "queued", "running"]);

export class ConversationShareError extends Error {
  constructor(message, { code, statusCode = 400 } = {}) {
    super(message);
    this.name = "ConversationShareError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function createConversationShareToken() {
  return crypto.randomBytes(32).toString("base64url");
}

export function digestConversationShareToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function createConversationShareTokenCodec(secret = "") {
  const key = crypto.createHash("sha256").update(`conversation-share:${secret}`).digest();

  return {
    encrypt(token) {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
      const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
    },
    decrypt(value) {
      const payload = Buffer.from(value, "base64url");
      if (payload.length < 29) throw new Error("Invalid conversation share token ciphertext");
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, payload.subarray(0, 12));
      decipher.setAuthTag(payload.subarray(12, 28));
      return Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()]).toString("utf8");
    },
  };
}

export function createPublicConversationSnapshot(snapshot) {
  if (!snapshot?.conversation || !snapshot.exchanges?.length) {
    throw new ConversationShareError("Only non-empty chats can be shared.", {
      code: "EMPTY_CONVERSATION",
      statusCode: 409,
    });
  }
  if (snapshot.exchanges.some(({ discussion }) => ACTIVE_DISCUSSION_STATUSES.has(discussion?.status))) {
    throw new ConversationShareError("Wait for the running chat to finish before sharing it.", {
      code: "CONVERSATION_RUNNING",
      statusCode: 409,
    });
  }

  const firstQuestion = snapshot.exchanges[0]?.discussion?.question;
  return {
    conversation: {
      mode: snapshot.conversation.mode,
      title: snapshot.conversation.title ?? deriveConversationTitle(firstQuestion),
      createdAt: snapshot.conversation.createdAt,
      updatedAt: snapshot.conversation.updatedAt,
    },
    exchanges: snapshot.exchanges.map(publicExchange),
  };
}

function publicExchange(exchange) {
  return {
    discussion: {
      id: exchange.discussion.id,
      question: exchange.discussion.question,
      mode: exchange.discussion.mode,
      status: exchange.discussion.status,
      completionReason: exchange.discussion.completionReason ?? null,
      endedAtRound: exchange.discussion.endedAtRound ?? null,
      createdAt: exchange.discussion.createdAt,
    },
    turns: exchange.turns.map((turn) => ({
      id: turn.id,
      model: turn.model,
      alias: turn.alias,
      round: turn.round,
      phase: turn.phase,
      status: turn.status,
      content: turn.content,
      payload: publicTurnPayload(turn.payload),
      createdAt: turn.createdAt,
    })),
    brief: exchange.brief
      ? {
          status: exchange.brief.status,
          payload: publicBriefPayload(exchange.brief.payload),
          createdAt: exchange.brief.createdAt,
        }
      : null,
  };
}

function publicTurnPayload(payload = {}) {
  const result = {};
  copyStrings(result, payload, ["text", "position", "strongestDisagreement", "retainedDissent", "newInsight", "changeReason"]);
  copyBooleans(result, payload, ["refrained", "changedPosition"]);
  copyStringArrays(result, payload, ["assumptions", "uncertainties", "risks", "openQuestions", "challengedClaimIds"]);
  if (Array.isArray(payload.claims)) {
    result.claims = payload.claims.map((claim) => pickTyped(claim, {
      id: "string",
      text: "string",
      confidence: "string",
    }));
  }
  return result;
}

function publicBriefPayload(payload = {}) {
  const result = {};
  copyStrings(result, payload, ["outcome", "generationStatus"]);
  for (const key of [
    "agreements",
    "disagreements",
    "tradeOffs",
    "assumptions",
    "unresolvedQuestions",
    "opinionChanges",
    "invalidItems",
  ]) {
    if (!Array.isArray(payload[key])) continue;
    result[key] = payload[key].map((item) => ({
      ...pickTyped(item, { title: "string", text: "string" }),
      ...(Array.isArray(item?.sourceTurnIds)
        ? { sourceTurnIds: item.sourceTurnIds.filter((value) => typeof value === "string") }
        : {}),
    }));
  }
  return result;
}

function copyStrings(target, source, keys) {
  for (const key of keys) if (typeof source[key] === "string") target[key] = source[key];
}

function copyBooleans(target, source, keys) {
  for (const key of keys) if (typeof source[key] === "boolean") target[key] = source[key];
}

function copyStringArrays(target, source, keys) {
  for (const key of keys) {
    if (Array.isArray(source[key])) target[key] = source[key].filter((value) => typeof value === "string");
  }
}

function pickTyped(value, shape) {
  if (!value || typeof value !== "object") return {};
  return Object.fromEntries(
    Object.entries(shape)
      .filter(([key, type]) => typeof value[key] === type)
      .map(([key]) => [key, value[key]]),
  );
}
