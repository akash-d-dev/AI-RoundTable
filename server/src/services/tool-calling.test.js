import { describe, expect, it, vi } from "vitest";
import { ToolCallingService } from "./tool-calling.js";

describe("ToolCallingService", () => {
  it("returns tool results to the requesting model before producing its final answer", async () => {
    const meshGateway = {
      completeWithTools: vi
        .fn()
        .mockResolvedValueOnce({
          content: null,
          toolCalls: [{ id: "call-1", type: "function", function: { name: "internet_search", arguments: '{"query":"current news"}' } }],
        })
        .mockResolvedValueOnce({ content: "Final answer with https://example.com", toolCalls: [] }),
    };
    const internetSearch = {
      search: vi.fn().mockResolvedValue({
        query: "current news",
        results: [{ title: "Example", url: "https://example.com", content: "Evidence" }],
      }),
    };
    const onToolEvent = vi.fn();
    const service = new ToolCallingService({ meshGateway, internetSearch });

    await expect(service.complete({ model: "openai/gpt-4o-mini", messages: [{ role: "user", content: "What changed?" }], mode: "regular", onToolEvent })).resolves.toBe(
      "Final answer with https://example.com",
    );
    expect(internetSearch.search).toHaveBeenCalledWith({ query: "current news", signal: undefined });
    expect(meshGateway.completeWithTools.mock.calls[1][0].messages.at(-1)).toMatchObject({
      role: "tool",
      tool_call_id: "call-1",
    });
    expect(onToolEvent).toHaveBeenCalledWith("tool_started", expect.objectContaining({ query: "current news" }));
    expect(onToolEvent).toHaveBeenCalledWith("tool_completed", expect.objectContaining({ resultCount: 1 }));
  });

  it("enforces the per-model search limit before the final completion", async () => {
    const toolCalls = [
      { id: "call-1", type: "function", function: { name: "internet_search", arguments: '{"query":"one"}' } },
      { id: "call-2", type: "function", function: { name: "internet_search", arguments: '{"query":"two"}' } },
      { id: "call-3", type: "function", function: { name: "internet_search", arguments: '{"query":"three"}' } },
    ];
    const meshGateway = {
      completeWithTools: vi
        .fn()
        .mockResolvedValueOnce({ content: null, toolCalls })
        .mockResolvedValueOnce({ content: "Final answer", toolCalls: [] }),
    };
    const internetSearch = { search: vi.fn().mockResolvedValue({ results: [] }) };
    const service = new ToolCallingService({ meshGateway, internetSearch });

    await expect(service.complete({ model: "openai/gpt-4o-mini", messages: [], mode: "regular" })).resolves.toBe("Final answer");
    expect(internetSearch.search).toHaveBeenCalledTimes(2);
    expect(meshGateway.completeWithTools.mock.calls[1][0].toolChoice).toBe("none");
  });
});
