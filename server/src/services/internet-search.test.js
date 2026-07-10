import { describe, expect, it, vi } from "vitest";
import { TavilySearchService } from "./internet-search.js";

describe("TavilySearchService", () => {
  it("sends a bounded Tavily search and returns compact source results", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        results: [
          { title: "Official source", url: "https://example.com", content: "Useful source content" },
          { title: "Missing URL", content: "Ignored" },
        ],
      }),
    });
    const service = new TavilySearchService({ apiKey: "tvly-test", fetchImpl });

    await expect(service.search({ query: " current facts " })).resolves.toEqual({
      query: "current facts",
      results: [{ title: "Official source", url: "https://example.com", content: "Useful source content" }],
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://api.tavily.com/search",
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: "Bearer tvly-test" }),
        body: JSON.stringify({ query: "current facts", search_depth: "basic", max_results: 5, include_answer: false }),
      }),
    );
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
