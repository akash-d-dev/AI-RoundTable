import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  createConversationShare,
  getAccess,
  getSharedConversation,
  listConversations,
  refreshConversationShare,
  renameConversation,
  revokeConversationShare,
  startConversation,
} from "./api.js";

const API_BASE = "http://localhost:3000";

afterEach(() => vi.unstubAllGlobals());

describe("frontend API client", () => {
  it("preserves structured backend errors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: "Login required.",
      code: "LOGIN_REQUIRED",
      loginUrl: "/api/auth/google",
      remaining: 0,
      required: 4,
    }), { status: 401, headers: { "Content-Type": "application/json" } })));

    await expect(getAccess()).rejects.toMatchObject({
      name: "ApiError",
      status: 401,
      code: "LOGIN_REQUIRED",
      loginUrl: `${API_BASE}/api/auth/google`,
      remaining: 0,
      required: 4,
    });
  });

  it("builds filtered cursor pagination requests", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ items: [], nextCursor: null }), { status: 200 }));
    vi.stubGlobal("fetch", fetch);

    await listConversations({ mode: "regular", cursor: "cursor-1", limit: 20 });

    expect(fetch).toHaveBeenCalledWith(`${API_BASE}/api/conversations?mode=regular&cursor=cursor-1&limit=20`, {
      credentials: "include",
    });
  });

  it("starts a conversation with one atomic request", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ discussion: {}, conversation: {} }), { status: 201 }));
    vi.stubGlobal("fetch", fetch);
    const payload = { mode: "regular", question: "Hi", context: "", models: ["a", "b"], rounds: 1, tools: { internet: false } };

    await startConversation(payload);

    expect(fetch).toHaveBeenCalledWith(`${API_BASE}/api/conversations/start`, expect.objectContaining({
      method: "POST",
      credentials: "include",
      body: JSON.stringify(payload),
    }));
  });

  it("renames a saved conversation", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ conversation: { id: "chat-1", title: "Roadmap" } }), { status: 200 }));
    vi.stubGlobal("fetch", fetch);

    await renameConversation("chat-1", "Roadmap");

    expect(fetch).toHaveBeenCalledWith(`${API_BASE}/api/conversations/chat-1`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Roadmap" }),
      credentials: "include",
    });
  });

  it("uses dedicated owner and public share endpoints", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ share: { active: true } }), { status: 200 }));
    vi.stubGlobal("fetch", fetch);

    await createConversationShare("chat-1");
    await refreshConversationShare("chat-1");
    await revokeConversationShare("chat-1");
    await getSharedConversation("share_token");

    expect(fetch).toHaveBeenNthCalledWith(1, `${API_BASE}/api/conversations/chat-1/share`, { method: "POST", credentials: "include" });
    expect(fetch).toHaveBeenNthCalledWith(2, `${API_BASE}/api/conversations/chat-1/share`, { method: "PUT", credentials: "include" });
    expect(fetch).toHaveBeenNthCalledWith(3, `${API_BASE}/api/conversations/chat-1/share`, { method: "DELETE", credentials: "include" });
    expect(fetch).toHaveBeenNthCalledWith(4, `${API_BASE}/api/shared-conversations/share_token`, { credentials: "include" });
  });

  it("exposes ApiError as an Error subtype", () => {
    expect(new ApiError({ status: 503 }, { error: "Unavailable", code: "DOWN" })).toBeInstanceOf(Error);
  });
});
