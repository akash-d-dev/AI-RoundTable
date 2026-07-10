import { CHAT_MODES } from "./chat-state.js";

export function parseChatRoute(pathname) {
  const segments = pathname.split("/").filter(Boolean);
  const mode = CHAT_MODES.includes(segments[0]) ? segments[0] : "regular";
  const conversationId = segments.length === 2 && mode === segments[0]
    ? safeDecode(segments[1])
    : null;

  return { mode, conversationId };
}

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

export function buildChatPath(mode, conversationId = null) {
  const safeMode = CHAT_MODES.includes(mode) ? mode : "regular";
  return conversationId
    ? `/${safeMode}/${encodeURIComponent(conversationId)}`
    : `/${safeMode}`;
}
