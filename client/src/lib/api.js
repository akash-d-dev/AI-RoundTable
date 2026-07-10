export async function getModels() {
  const response = await fetch("/api/models");
  return readJson(response);
}

export async function getCurrentUser() {
  const response = await fetch("/api/auth/me");
  return readJson(response);
}

export async function logout() {
  const response = await fetch("/api/auth/logout", {
    method: "POST",
  });
  return readJson(response);
}

export async function createDiscussion(payload) {
  const response = await fetch("/api/discussions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return readJson(response);
}

export async function createConversation(payload) {
  const response = await fetch("/api/conversations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return readJson(response);
}

export async function createExchange(conversationId, payload) {
  const response = await fetch(`/api/conversations/${conversationId}/exchanges`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return readJson(response);
}

export async function getConversation(id) {
  const response = await fetch(`/api/conversations/${id}`);
  return readJson(response);
}

export async function getActiveConversation(mode) {
  const response = await fetch(`/api/conversations/active/${mode}`);
  if (response.status === 404) return null;
  return readJson(response);
}

export async function getDiscussion(id) {
  const response = await fetch(`/api/discussions/${id}`);
  return readJson(response);
}

export async function cancelDiscussion(id) {
  const response = await fetch(`/api/discussions/${id}/cancel`, {
    method: "POST",
  });
  return readJson(response);
}

export function openDiscussionEvents(id, handlers) {
  const source = new EventSource(`/api/discussions/${id}/events`);
  const notify = (event) => {
    handlers.onEvent?.({
      type: event.type,
      data: event.data ? JSON.parse(event.data) : {},
    });
  };

  [
    "discussion_created",
    "stage_started",
    "turn_completed",
    "brief_completed",
    "discussion_completed",
    "discussion_failed",
    "discussion_cancelled",
  ].forEach((type) => source.addEventListener(type, notify));

  source.onerror = () => handlers.onError?.();
  return () => source.close();
}

async function readJson(response) {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error ?? "Request failed");
  }
  return payload;
}
