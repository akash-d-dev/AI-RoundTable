import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, getAccess, listConversations, startConversation } from "./api.js";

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
      loginUrl: "/api/auth/google",
      remaining: 0,
      required: 4,
    });
  });

  it("builds filtered cursor pagination requests", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ items: [], nextCursor: null }), { status: 200 }));
    vi.stubGlobal("fetch", fetch);

    await listConversations({ mode: "regular", cursor: "cursor-1", limit: 20 });

    expect(fetch).toHaveBeenCalledWith("/api/conversations?mode=regular&cursor=cursor-1&limit=20");
  });

  it("starts a conversation with one atomic request", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ discussion: {}, conversation: {} }), { status: 201 }));
    vi.stubGlobal("fetch", fetch);
    const payload = { mode: "regular", question: "Hi", context: "", models: ["a", "b"], rounds: 1, tools: { internet: false } };

    await startConversation(payload);

    expect(fetch).toHaveBeenCalledWith("/api/conversations/start", expect.objectContaining({
      method: "POST",
      body: JSON.stringify(payload),
    }));
  });

  it("exposes ApiError as an Error subtype", () => {
    expect(new ApiError({ status: 503 }, { error: "Unavailable", code: "DOWN" })).toBeInstanceOf(Error);
  });
});
