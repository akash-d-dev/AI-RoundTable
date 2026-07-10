export const CONVERSATION_TITLE_MAX_LENGTH = 80;
export const CONVERSATION_HISTORY_MAX_LIMIT = 50;

export function deriveConversationTitle(question) {
  const title = String(question ?? "").replace(/\s+/g, " ").trim();
  if (!title) return "Untitled chat";
  if (title.length <= CONVERSATION_TITLE_MAX_LENGTH) return title;
  return `${title.slice(0, CONVERSATION_TITLE_MAX_LENGTH - 1).trimEnd()}…`;
}

export function encodeConversationCursor({ updatedAt, id }) {
  const date = updatedAt instanceof Date ? updatedAt : new Date(updatedAt);
  if (Number.isNaN(date.getTime()) || typeof id !== "string" || !id) {
    throw new TypeError("Invalid conversation cursor values");
  }
  return Buffer.from(JSON.stringify([date.toISOString(), id])).toString("base64url");
}

export function decodeConversationCursor(cursor) {
  if (!cursor) return null;
  try {
    const [updatedAt, id, ...rest] = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    const date = new Date(updatedAt);
    if (rest.length || typeof updatedAt !== "string" || Number.isNaN(date.getTime()) || typeof id !== "string" || !id) {
      throw new Error("Malformed cursor");
    }
    return { updatedAt: date, id };
  } catch {
    const error = new TypeError("Invalid conversation cursor");
    error.code = "INVALID_CONVERSATION_CURSOR";
    throw error;
  }
}

export function normalizeHistoryLimit(limit) {
  if (!Number.isInteger(limit) || limit < 1 || limit > CONVERSATION_HISTORY_MAX_LIMIT) {
    throw new RangeError(`Conversation history limit must be an integer between 1 and ${CONVERSATION_HISTORY_MAX_LIMIT}`);
  }
  return limit;
}
