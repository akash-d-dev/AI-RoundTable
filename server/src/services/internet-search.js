const MAX_QUERY_LENGTH = 400;
const MAX_RESULTS = 5;
const MAX_RESULT_TEXT_LENGTH = 1_200;

export const INTERNET_SEARCH_TOOL = {
  type: "function",
  function: {
    name: "internet_search",
    description: "Search the public internet for current information and source URLs.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        query: {
          type: "string",
          description: "A focused web search query.",
        },
      },
      required: ["query"],
    },
  },
};

export class TavilySearchService {
  constructor({ apiKey, searchUrl, timeoutMs, fetchImpl = fetch } = {}) {
    this.apiKey = apiKey ?? "";
    this.searchUrl = searchUrl ?? "https://api.tavily.com/search";
    this.timeoutMs = timeoutMs ?? 10_000;
    this.fetch = fetchImpl;
  }

  async search({ query, signal }) {
    const normalizedQuery = normalizeQuery(query);
    if (!normalizedQuery) {
      return { error: "Internet search requires a non-empty query.", results: [] };
    }
    if (!this.apiKey) {
      return { error: "Internet search is not configured on this server.", results: [] };
    }

    const controller = new AbortController();
    const abortFromParent = () => controller.abort();
    signal?.addEventListener("abort", abortFromParent, { once: true });
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetch(this.searchUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          query: normalizedQuery,
          search_depth: "basic",
          max_results: MAX_RESULTS,
          include_answer: false,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        return { error: "Internet search is temporarily unavailable.", results: [] };
      }

      const payload = await response.json();
      return {
        query: normalizedQuery,
        results: normalizeResults(payload.results),
      };
    } catch (error) {
      if (signal?.aborted) throw error;
      return {
        error: controller.signal.aborted ? "Internet search timed out." : "Internet search is temporarily unavailable.",
        results: [],
      };
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abortFromParent);
    }
  }
}

function normalizeQuery(query) {
  return typeof query === "string" ? query.trim().slice(0, MAX_QUERY_LENGTH) : "";
}

function normalizeResults(results) {
  if (!Array.isArray(results)) return [];
  return results.slice(0, MAX_RESULTS).flatMap((result) => {
    if (!result?.url || !result?.title) return [];
    return [
      {
        title: String(result.title).slice(0, 300),
        url: String(result.url),
        content: String(result.content ?? "").slice(0, MAX_RESULT_TEXT_LENGTH),
      },
    ];
  });
}
