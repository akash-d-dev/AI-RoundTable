import { clearAccessToken, getAccessToken } from "./auth-token.js";

const API_BASE = (import.meta.env?.VITE_API_BASE_URL ?? "").replace(/\/$/, "");

export function apiUrl(path) {
  return `${API_BASE}${path}`;
}

function apiFetch(path, options = {}) {
  const token = getAccessToken();
  const requestOptions = token
    ? { ...options, headers: new Headers(options.headers) }
    : options;
  if (token) requestOptions.headers.set("Authorization", `Bearer ${token}`);
  return fetch(apiUrl(path), {
    ...requestOptions,
  });
}

export async function getModels() {
  const response = await apiFetch("/api/models");
  return readJson(response);
}

export async function getCurrentUser() {
  const response = await apiFetch("/api/auth/me");
  return readJson(response);
}

export async function getAccess() {
  const response = await apiFetch("/api/access");
  return readJson(response);
}

export async function getUserContext() {
  const response = await apiFetch("/api/user/context");
  return readJson(response);
}

export async function saveUserContext(payload) {
  const response = await apiFetch("/api/user/context", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return readJson(response);
}

export async function logout() {
  try {
    const response = await apiFetch("/api/auth/logout", { method: "POST" });
    return await readJson(response);
  } finally {
    clearAccessToken();
  }
}

export async function createDiscussion(payload) {
  const response = await apiFetch("/api/discussions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return readJson(response);
}

export async function createConversation(payload) {
  const response = await apiFetch("/api/conversations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return readJson(response);
}

export async function createExchange(conversationId, payload) {
  const response = await apiFetch(`/api/conversations/${conversationId}/exchanges`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return readJson(response);
}

export async function startConversation(payload) {
  const response = await apiFetch("/api/conversations/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return readJson(response);
}

export async function listConversations({ mode, cursor, limit = 20 } = {}) {
  const params = new URLSearchParams();
  if (mode) params.set("mode", mode);
  if (cursor) params.set("cursor", cursor);
  params.set("limit", String(limit));
  const response = await apiFetch(`/api/conversations?${params.toString()}`);
  return readJson(response);
}

export async function deleteConversation(id) {
  const response = await apiFetch(`/api/conversations/${id}`, {
    method: "DELETE",
  });
  return readJson(response);
}

export async function renameConversation(id, title) {
  const response = await apiFetch(`/api/conversations/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  });
  return readJson(response);
}

export async function getConversation(id) {
  const response = await apiFetch(`/api/conversations/${id}`);
  return readJson(response);
}

export async function getConversationShare(id) {
  const response = await apiFetch(`/api/conversations/${id}/share`);
  return readJson(response);
}

export async function createConversationShare(id) {
  const response = await apiFetch(`/api/conversations/${id}/share`, { method: "POST" });
  return readJson(response);
}

export async function refreshConversationShare(id) {
  const response = await apiFetch(`/api/conversations/${id}/share`, { method: "PUT" });
  return readJson(response);
}

export async function revokeConversationShare(id) {
  const response = await apiFetch(`/api/conversations/${id}/share`, { method: "DELETE" });
  return readJson(response);
}

export async function getSharedConversation(token) {
  const response = await apiFetch(`/api/shared-conversations/${encodeURIComponent(token)}`);
  return readJson(response);
}

export async function compactConversation(id) {
  const response = await apiFetch(`/api/conversations/${id}/compact`, { method: "POST" });
  return readJson(response);
}

export async function getActiveConversation(mode) {
  const response = await apiFetch(`/api/conversations/active/${mode}`);
  if (response.status === 404) return null;
  return readJson(response);
}

export async function getDiscussion(id) {
  const response = await apiFetch(`/api/discussions/${id}`);
  return readJson(response);
}

export async function cancelDiscussion(id) {
  const response = await apiFetch(`/api/discussions/${id}/cancel`, {
    method: "POST",
  });
  return readJson(response);
}

export async function retryDiscussionTurn(discussionId, turnId) {
  const response = await apiFetch(`/api/discussions/${discussionId}/turns/${turnId}/retry`, { method: "POST" });
  return readJson(response);
}

export function openDiscussionEvents(id, handlers) {
  const params = new URLSearchParams();
  const token = getAccessToken();
  if (token) params.set("access_token", token);
  const query = params.size ? `?${params.toString()}` : "";
  const source = new EventSource(apiUrl(`/api/discussions/${id}/events${query}`));
  const notify = (event) => {
    handlers.onEvent?.({
      type: event.type,
      data: event.data ? JSON.parse(event.data) : {},
    });
  };

  [
    "discussion_created",
    "stage_started",
    "tool_started",
    "tool_completed",
    "tool_failed",
    "stream_snapshot",
    "turn_started",
    "turn_delta",
    "turn_completed",
    "brief_started",
    "brief_retrying",
    "brief_delta",
    "brief_completed",
    "context_usage_updated",
    "context_compaction_started",
    "context_compaction_completed",
    "context_compaction_failed",
    "discussion_completed",
    "discussion_failed",
    "discussion_cancelled",
  ].forEach((type) => source.addEventListener(type, notify));

  source.onerror = () => handlers.onError?.();
  return () => source.close();
}

export class ApiError extends Error {
  constructor(response, payload = {}) {
    super(payload.error ?? "Request failed");
    this.name = "ApiError";
    this.status = response.status;
    this.code = payload.code ?? "";
    this.loginUrl = payload.loginUrl ? apiUrl(payload.loginUrl) : "";
    this.details = payload;
    this.limit = payload.limit;
    this.used = payload.used;
    this.remaining = payload.remaining;
    this.required = payload.required;
  }
}

async function readJson(response) {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(response, payload);
  }
  return payload;
}
