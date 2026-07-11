import { describe, expect, it, vi } from "vitest";
import { TavilySearchService } from "./internet-search.js";

describe("TavilySearchService", () => {
  it("sends a bounded Tavily search and returns compact source results", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        answer: "Current answer",
        results: [
          { title: "Official source", url: "https://example.com", content: "Short snippet", raw_content: "Useful source content", published_date: "2026-07-11" },
          { title: "Missing URL", content: "Ignored" },
        ],
      }),
    });
    const service = new TavilySearchService({ apiKey: "tvly-test", fetchImpl });

    await expect(service.search({ query: " current facts " })).resolves.toEqual({
      query: "current facts",
      answer: "Current answer",
      results: [{ title: "Official source", url: "https://example.com", content: "Useful source content", publishedDate: "2026-07-11" }],
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://api.tavily.com/search",
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: "Bearer tvly-test" }),
        body: JSON.stringify({
          query: "current facts",
          search_depth: "advanced",
          max_results: 5,
          include_answer: "advanced",
          include_raw_content: "markdown",
        }),
      }),
    );
  });

  it("shares in-flight and recent identical searches", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ results: [{ title: "One", url: "https://example.com/one", content: "Evidence" }] }),
    });
    const service = new TavilySearchService({ apiKey: "tvly-test", fetchImpl });

    const [first, second] = await Promise.all([
      service.search({ query: "same query" }),
      service.search({ query: "same query" }),
    ]);
    const third = await service.search({ query: "same query" });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(first.cached).toBeUndefined();
    expect(second.cached).toBe(true);
    expect(third.cached).toBe(true);
  });

  it("returns safe errors for missing configuration and provider failures", async () => {
    await expect(new TavilySearchService().search({ query: "news" })).resolves.toEqual({
      error: "Internet search is not configured on this server.",
      results: [],
    });

    const service = new TavilySearchService({
      apiKey: "tvly-test",
      fetchImpl: vi.fn().mockResolvedValue({ ok: false }),
    });
    await expect(service.search({ query: "news" })).resolves.toEqual({
      error: "Internet search is temporarily unavailable.",
      results: [],
    });
  });
});
