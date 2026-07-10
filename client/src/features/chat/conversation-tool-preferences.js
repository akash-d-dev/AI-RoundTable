const STORAGE_KEY = "ai-council:conversation-tool-preferences:v1";

export function getConversationInternetPreference(conversationId, storage = globalThis.localStorage) {
  if (!conversationId) return null;
  const preferences = readPreferences(storage);
  return typeof preferences[conversationId] === "boolean" ? preferences[conversationId] : null;
}

export function saveConversationInternetPreference(conversationId, enabled, storage = globalThis.localStorage) {
  if (!conversationId || typeof enabled !== "boolean") return;
  const preferences = readPreferences(storage);
  writePreferences({ ...preferences, [conversationId]: enabled }, storage);
}

export function removeConversationInternetPreference(conversationId, storage = globalThis.localStorage) {
  if (!conversationId) return;
  const preferences = readPreferences(storage);
  if (!Object.hasOwn(preferences, conversationId)) return;
  delete preferences[conversationId];
  writePreferences(preferences, storage);
}

function readPreferences(storage) {
  try {
    const value = storage?.getItem(STORAGE_KEY);
    const parsed = value ? JSON.parse(value) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writePreferences(preferences, storage) {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch {}
}
