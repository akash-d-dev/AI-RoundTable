import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  createConversationShare,
  getAccess,
  getSharedConversation,
  listConversations,
  logout,
  openDiscussionEvents,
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
    });
  });

  it("starts a conversation with one atomic request", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ discussion: {}, conversation: {} }), { status: 201 }));
    vi.stubGlobal("fetch", fetch);
    const payload = { mode: "regular", question: "Hi", context: "", models: ["a", "b"], rounds: 1, tools: { internet: false } };

    await startConversation(payload);

    expect(fetch).toHaveBeenCalledWith(`${API_BASE}/api/conversations/start`, expect.objectContaining({
      method: "POST",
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
    });
  });

  it("uses dedicated owner and public share endpoints", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ share: { active: true } }), { status: 200 }));
    vi.stubGlobal("fetch", fetch);

    await createConversationShare("chat-1");
    await refreshConversationShare("chat-1");
    await revokeConversationShare("chat-1");
    await getSharedConversation("share_token");

    expect(fetch).toHaveBeenNthCalledWith(1, `${API_BASE}/api/conversations/chat-1/share`, { method: "POST" });
    expect(fetch).toHaveBeenNthCalledWith(2, `${API_BASE}/api/conversations/chat-1/share`, { method: "PUT" });
    expect(fetch).toHaveBeenNthCalledWith(3, `${API_BASE}/api/conversations/chat-1/share`, { method: "DELETE" });
    expect(fetch).toHaveBeenNthCalledWith(4, `${API_BASE}/api/shared-conversations/share_token`, {});
  });

  it("attaches the stored Bearer token without overwriting request headers", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ authenticated: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    vi.stubGlobal("localStorage", {
      getItem: () => "signed.jwt.token",
      removeItem: vi.fn(),
    });

    await renameConversation("chat-1", "Roadmap");

    const options = fetch.mock.calls[0][1];
    expect(options.headers).toBeInstanceOf(Headers);
    expect(options.headers.get("Authorization")).toBe("Bearer signed.jwt.token");
    expect(options.headers.get("Content-Type")).toBe("application/json");
  });

  it("passes the token to EventSource and clears it after logout", async () => {
    const removeItem = vi.fn();
    vi.stubGlobal("localStorage", { getItem: () => "signed.jwt.token", removeItem });
    const eventSource = vi.fn(function EventSource(url) {
      this.url = url;
      this.addEventListener = vi.fn();
      this.close = vi.fn();
    });
    vi.stubGlobal("EventSource", eventSource);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 })));

    const close = openDiscussionEvents("discussion-1", {});
    expect(eventSource).toHaveBeenCalledWith(
      `${API_BASE}/api/discussions/discussion-1/events?access_token=signed.jwt.token`,
    );
    close();
    await logout();
    expect(removeItem).toHaveBeenCalledWith("ai-council:access-token:v1");
  });

  it("exposes ApiError as an Error subtype", () => {
    expect(new ApiError({ status: 503 }, { error: "Unavailable", code: "DOWN" })).toBeInstanceOf(Error);
  });
});
