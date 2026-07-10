import { describe, expect, it } from "vitest";
import { buildChatPath, parseChatRoute } from "./chat-route.js";

describe("chat routes", () => {
  it("parses mode and conversation routes", () => {
    expect(parseChatRoute("/regular/chat-123")).toEqual({ mode: "regular", conversationId: "chat-123" });
    expect(parseChatRoute("/auditable/a%20b")).toEqual({ mode: "auditable", conversationId: "a b" });
  });

  it("falls back to a new regular chat for unsupported paths", () => {
    expect(parseChatRoute("/")).toEqual({ mode: "regular", conversationId: null });
    expect(parseChatRoute("/unsupported/chat-123")).toEqual({ mode: "regular", conversationId: null });
  });

  it("builds encoded chat paths", () => {
    expect(buildChatPath("regular", "a b")).toBe("/regular/a%20b");
    expect(buildChatPath("auditable")).toBe("/auditable");
  });
});
