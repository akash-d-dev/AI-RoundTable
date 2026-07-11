import { describe, expect, it, vi } from "vitest";
import { buildResearchPlan, extractQuestion, ToolCallingService } from "./tool-calling.js";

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

  it("supplies Internet results to Compare diagnostic completions without using Chat Completions", async () => {
    const meshGateway = {
      compareOnly: true,
      completeWithTools: vi.fn().mockResolvedValue({ content: "Compare-backed answer", toolCalls: [] }),
    };
    const internetSearch = {
      search: vi.fn().mockImplementation(async ({ query }) => ({
        query,
        results: [{ title: "Official source", url: "https://example.com/policy", content: "Verified update" }],
      })),
    };
    const onToolEvent = vi.fn();
    const service = new ToolCallingService({ meshGateway, internetSearch });

    await expect(service.complete({
      model: "openai/gpt-4o-mini",
      messages: [{ role: "user", content: "Question: latest policy update" }],
      mode: "regular",
      onToolEvent,
    })).resolves.toBe("Compare-backed answer");

    expect(internetSearch.search).toHaveBeenCalledOnce();
    expect(internetSearch.search).toHaveBeenCalledWith(expect.objectContaining({
      query: expect.stringContaining("latest policy update"),
      options: expect.objectContaining({ searchDepth: "advanced" }),
    }));
    expect(meshGateway.completeWithTools).toHaveBeenCalledWith(expect.objectContaining({
      tools: [],
      toolChoice: "none",
      messages: expect.arrayContaining([expect.objectContaining({
        role: "system",
        content: expect.stringContaining("https://example.com/policy"),
      })]),
    }));
    expect(meshGateway.completeWithTools.mock.calls[0][0].messages.at(-1).content).toContain("Do not dump or summarize the result set");
    expect(onToolEvent).toHaveBeenCalledWith("tool_completed", expect.objectContaining({
      resultCount: 1,
      sources: [{ title: "Official source", url: "https://example.com/policy" }],
    }));
  });

  it("plans current sports research with official and match-specific searches", () => {
    const plan = buildResearchPlan("What FIFA match is coming up next and who will win?", new Date("2026-07-11T10:00:00Z"));

    expect(plan.currentDate).toBe("2026-07-11");
    expect(plan.queries).toHaveLength(2);
    expect(plan.queries[0]).toContain("site:fifa.com");
    expect(plan.queries.every((query) => query.includes("2026-07-11"))).toBe(true);
    expect(plan.requirements).toContain("match-specific evidence");
  });

  it("combines and exposes sources from both current sports searches", async () => {
    const meshGateway = {
      compareOnly: true,
      completeWithTools: vi.fn().mockResolvedValue({ content: "Researched answer", toolCalls: [] }),
    };
    const internetSearch = {
      search: vi.fn().mockImplementation(async ({ query }) => ({
        query,
        cached: true,
        results: [{ title: query.startsWith("site:fifa.com") ? "FIFA fixture" : "Match odds", url: query.startsWith("site:fifa.com") ? "https://fifa.com/fixture" : "https://example.com/odds", content: "Evidence" }],
      })),
    };
    const onToolEvent = vi.fn();
    const service = new ToolCallingService({ meshGateway, internetSearch });

    await service.complete({
      model: "model-a",
      messages: [{ role: "user", content: "Question: What FIFA match is coming up next and who will win?" }],
      mode: "regular",
      onToolEvent,
    });

    expect(internetSearch.search).toHaveBeenCalledTimes(2);
    expect(meshGateway.completeWithTools.mock.calls[0][0].messages.at(-1).content).toContain("Tournament-winner odds are not match-specific odds");
    expect(onToolEvent).toHaveBeenCalledWith("tool_completed", expect.objectContaining({ resultCount: 2, cached: true }));
  });

  it("extracts questions from both prompt shapes", () => {
    expect(extractQuestion([{ role: "user", content: JSON.stringify({ question: "Structured question" }) }])).toBe("Structured question");
    expect(extractQuestion([{ role: "user", content: "Question: Plain question\n\nTranscript so far:" }])).toBe("Plain question");
  });

  it("streams the final answer after executing streamed tool calls", async () => {
    const meshGateway = {
      streamWithTools: vi
        .fn()
        .mockResolvedValueOnce({
          content: "I will search first.",
          toolCalls: [{ id: "call-1", type: "function", function: { name: "internet_search", arguments: '{"query":"evidence"}' } }],
        })
        .mockImplementationOnce(async ({ onDelta }) => {
          await onDelta("Final ");
          await onDelta("answer");
          return { content: "Final answer", toolCalls: [] };
        }),
    };
    const internetSearch = { search: vi.fn().mockResolvedValue({ results: [] }) };
    const service = new ToolCallingService({ meshGateway, internetSearch });
    const deltas = [];

    await expect(service.stream({
      model: "model-a",
      messages: [{ role: "user", content: "Question: evidence" }],
      mode: "regular",
      onDelta: (delta) => deltas.push(delta),
    })).resolves.toBe("Final answer");

    expect(internetSearch.search).toHaveBeenCalledTimes(1);
    expect(deltas).toEqual(["Final ", "answer"]);
  });
});
