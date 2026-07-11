const MAX_QUERY_LENGTH = 400;
const MAX_RESULTS = 5;
const MAX_RESULT_TEXT_LENGTH = 3_500;
const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1_000;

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
          description: "A focused web search query. For current or upcoming events, include today's date and request exact dates, times, entities, and official sources.",
        },
      },
      required: ["query"],
    },
  },
};

export class TavilySearchService {
  constructor({ apiKey, searchUrl, timeoutMs, fetchImpl = fetch, cacheTtlMs = DEFAULT_CACHE_TTL_MS, now = () => new Date() } = {}) {
    this.apiKey = apiKey ?? "";
    this.searchUrl = searchUrl ?? "https://api.tavily.com/search";
    this.timeoutMs = timeoutMs ?? 20_000;
    this.fetch = fetchImpl;
    this.cacheTtlMs = cacheTtlMs;
    this.now = now;
    this.cache = new Map();
  }

  async search({ query, signal, options = {} }) {
    const normalizedQuery = normalizeQuery(query);
    if (!normalizedQuery) {
      return { error: "Internet search requires a non-empty query.", results: [] };
    }
    if (!this.apiKey) {
      return { error: "Internet search is not configured on this server.", results: [] };
    }

    const requestBody = buildSearchRequest(normalizedQuery, options);
    const cacheKey = JSON.stringify(requestBody);
    const cached = this.cache.get(cacheKey);
    const nowMs = this.now().getTime();
    if (cached?.value && cached.expiresAt > nowMs) return { ...cached.value, cached: true };
    if (cached?.promise) return { ...(await cached.promise), cached: true };

    const promise = this.performSearch({ requestBody, normalizedQuery, signal });
    this.cache.set(cacheKey, { promise });
    const result = await promise;
    if (!result.error) {
      this.cache.set(cacheKey, { value: result, expiresAt: nowMs + this.cacheTtlMs });
    } else {
      this.cache.delete(cacheKey);
    }
    return result;
  }

  async performSearch({ requestBody, normalizedQuery, signal }) {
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
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });

      if (!response.ok) {
        return { error: "Internet search is temporarily unavailable.", results: [] };
      }

      const payload = await response.json();
      return {
        query: normalizedQuery,
        answer: typeof payload.answer === "string" ? payload.answer.slice(0, 4_000) : "",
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

function buildSearchRequest(query, options) {
  return {
    query,
    search_depth: options.searchDepth ?? "advanced",
    max_results: options.maxResults ?? MAX_RESULTS,
    include_answer: options.includeAnswer ?? "advanced",
    include_raw_content: options.includeRawContent ?? "markdown",
    ...(options.topic ? { topic: options.topic } : {}),
    ...(options.timeRange ? { time_range: options.timeRange } : {}),
    ...(options.includeDomains?.length ? { include_domains: options.includeDomains } : {}),
  };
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
        content: String(result.raw_content ?? result.content ?? "").slice(0, MAX_RESULT_TEXT_LENGTH),
        publishedDate: typeof result.published_date === "string" ? result.published_date : null,
      },
    ];
  });
}
