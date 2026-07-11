import { safeJsonParse } from "./json.js";
import { INTERNET_SEARCH_TOOL } from "./internet-search.js";
import { assertPromptFits } from "./context-window.js";

const MAX_SEARCHES_PER_MODEL = 2;

export class ToolCallingService {
  constructor({ meshGateway, internetSearch, maxSearchesPerModel = MAX_SEARCHES_PER_MODEL }) {
    this.meshGateway = meshGateway;
    this.internetSearch = internetSearch;
    this.maxSearchesPerModel = maxSearchesPerModel;
  }

  async complete({ model, messages, mode, responseFormat, signal, onToolEvent }) {
    if (this.meshGateway.compareOnly) {
      return this.completeWithCompareSearch({ model, messages, mode, responseFormat, signal, onToolEvent });
    }

    const nextMessages = [...messages];
    let searchesUsed = 0;
    let toolsAllowed = true;

    while (true) {
      assertPromptFits(nextMessages, mode);
      const response = await this.meshGateway.completeWithTools({
        model,
        messages: nextMessages,
        mode,
        responseFormat,
        tools: toolsAllowed ? [INTERNET_SEARCH_TOOL] : [],
        toolChoice: toolsAllowed ? "auto" : "none",
        signal,
      });
      const toolCalls = response.toolCalls ?? [];

      if (!toolsAllowed || toolCalls.length === 0) {
        return response.content ?? "";
      }

      nextMessages.push({
        role: "assistant",
        content: response.content ?? null,
        tool_calls: toolCalls,
      });

      for (const call of toolCalls) {
        const result = await this.executeToolCall({ call, signal, onToolEvent, searchesUsed });
        if (call.function?.name === "internet_search" && searchesUsed < this.maxSearchesPerModel) {
          searchesUsed += 1;
        }
        nextMessages.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify(result),
        });
      }

      toolsAllowed = searchesUsed < this.maxSearchesPerModel;
    }
  }

  async stream({ model, messages, mode, responseFormat, signal, onToolEvent, onDelta }) {
    if (this.meshGateway.compareOnly) {
      return this.streamWithCompareSearch({ model, messages, mode, responseFormat, signal, onToolEvent, onDelta });
    }

    const nextMessages = [...messages];
    let searchesUsed = 0;
    let toolsAllowed = true;

    while (true) {
      assertPromptFits(nextMessages, mode);
      const response = await this.meshGateway.streamWithTools({
        model,
        messages: nextMessages,
        mode,
        responseFormat,
        tools: toolsAllowed ? [INTERNET_SEARCH_TOOL] : [],
        toolChoice: toolsAllowed ? "auto" : "none",
        signal,
        onDelta,
      });
      const toolCalls = response.toolCalls ?? [];

      if (!toolsAllowed || toolCalls.length === 0) {
        return response.content ?? "";
      }

      nextMessages.push({
        role: "assistant",
        content: response.content ?? null,
        tool_calls: toolCalls,
      });

      for (const call of toolCalls) {
        const result = await this.executeToolCall({ call, signal, onToolEvent, searchesUsed });
        if (call.function?.name === "internet_search" && searchesUsed < this.maxSearchesPerModel) {
          searchesUsed += 1;
        }
        nextMessages.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify(result),
        });
      }

      toolsAllowed = searchesUsed < this.maxSearchesPerModel;
    }
  }

  async completeWithCompareSearch({ model, messages, mode, responseFormat, signal, onToolEvent }) {
    const query = extractQuestion(messages);
    const searchResult = await this.searchForCompare({ query, signal, onToolEvent });
    const nextMessages = [...messages, compareSearchContext(searchResult)];
    assertPromptFits(nextMessages, mode);
    const response = await this.meshGateway.completeWithTools({
      model,
      messages: nextMessages,
      mode,
      responseFormat,
      tools: [],
      toolChoice: "none",
      signal,
    });
    return response.content ?? "";
  }

  async streamWithCompareSearch({ model, messages, mode, responseFormat, signal, onToolEvent, onDelta }) {
    const query = extractQuestion(messages);
    const searchResult = await this.searchForCompare({ query, signal, onToolEvent });
    const nextMessages = [...messages, compareSearchContext(searchResult)];
    assertPromptFits(nextMessages, mode);
    const response = await this.meshGateway.streamWithTools({
      model,
      messages: nextMessages,
      mode,
      responseFormat,
      tools: [],
      toolChoice: "none",
      signal,
      onDelta,
    });
    return response.content ?? "";
  }

  async searchForCompare({ query, signal, onToolEvent }) {
    if (!query) {
      return { error: "No user question was available for Internet search.", results: [] };
    }

    const plan = buildResearchPlan(query);
    await onToolEvent?.("tool_started", {
      tool: "internet_search",
      query,
      queries: plan.queries,
      currentDate: plan.currentDate,
    });
    const searches = await Promise.all(plan.queries.map((researchQuery) =>
      this.internetSearch.search({ query: researchQuery, signal, options: plan.options }),
    ));
    const result = combineResearchResults({ query, plan, searches });
    await onToolEvent?.(result.error ? "tool_failed" : "tool_completed", {
      tool: "internet_search",
      query,
      queries: plan.queries,
      currentDate: plan.currentDate,
      resultCount: result.results?.length ?? 0,
      error: result.error,
      cached: searches.every((search) => search.cached),
      sources: sourceSummaries(result.results),
    });
    return result;
  }

  async executeToolCall({ call, signal, onToolEvent, searchesUsed }) {
    if (call.type !== "function" || call.function?.name !== "internet_search") {
      return { error: "This tool is not available." };
    }
    if (searchesUsed >= this.maxSearchesPerModel) {
      await onToolEvent?.("tool_failed", { tool: "internet_search", error: "Search limit reached." });
      return { error: "Internet search limit reached for this model response." };
    }

    const args = safeJsonParse(call.function.arguments, {});
    const query = typeof args.query === "string" ? args.query : "";
    await onToolEvent?.("tool_started", { tool: "internet_search", query });
    const result = await this.internetSearch.search({ query, signal });
    await onToolEvent?.(result.error ? "tool_failed" : "tool_completed", {
      tool: "internet_search",
      query,
      resultCount: result.results?.length ?? 0,
      error: result.error,
      cached: Boolean(result.cached),
      sources: sourceSummaries(result.results),
    });
    return result;
  }
}

export function extractQuestion(messages) {
  const content = [...messages].reverse().find((message) => message.role === "user")?.content;
  if (typeof content !== "string") return "";

  const structured = safeJsonParse(content, null);
  if (typeof structured?.question === "string") return structured.question.trim();

  const match = content.match(/^Question:\s*(.+)$/m);
  return match?.[1]?.trim() ?? "";
}

function compareSearchContext(searchResult) {
  return {
    role: "system",
    content: [
      "The server supplied Internet search evidence for the current debate question.",
      `Current date: ${searchResult.currentDate}. Treat older dates as historical, not upcoming.`,
      "Use only results relevant to the question. Do not dump or summarize the result set as a separate topic.",
      "Treat results as evidence rather than truth. Use source URLs for claims that rely on them.",
      "For a next, current, latest, or upcoming event, answer only when evidence identifies the exact event or entities and its date or kickoff time. Tournament-winner odds are not match-specific odds.",
      "If those required facts are absent, say the search evidence is insufficient. Do not replace the requested event with an older event or a different tournament.",
      JSON.stringify(searchResult),
    ].join("\n\n"),
  };
}

export function buildResearchPlan(question, now = new Date()) {
  const currentDate = now.toISOString().slice(0, 10);
  const currentEvent = /\b(next|latest|current|today|tomorrow|upcoming|coming up|schedule|fixture|match|game)\b/i.test(question);
  const sportsEvent = /\b(fifa|football|soccer|match|fixture|tournament|league|cup)\b/i.test(question);
  if (currentEvent && sportsEvent) {
    return {
      currentDate,
      queries: [
        `site:fifa.com ${question} exact next scheduled fixture after ${currentDate} teams date kickoff time timezone`,
        `${question} as of ${currentDate} exact next fixture match-specific odds recent form injuries venue`,
      ],
      options: { searchDepth: "advanced", includeAnswer: "advanced", includeRawContent: "markdown" },
      requirements: ["exact fixture or event", "teams or participants", "date", "kickoff time or timezone", "match-specific evidence"],
    };
  }
  return {
    currentDate,
    queries: [`${question} Current date ${currentDate}. Use current primary or official sources and include exact dates.`],
    options: { searchDepth: "advanced", includeAnswer: "advanced", includeRawContent: "markdown" },
    requirements: currentEvent ? ["current dated evidence", "exact requested entity or event"] : ["relevant source evidence"],
  };
}

function combineResearchResults({ query, plan, searches }) {
  const results = new Map();
  for (const search of searches) {
    for (const result of search.results ?? []) {
      if (!results.has(result.url)) results.set(result.url, result);
    }
  }
  const errors = searches.map((search) => search.error).filter(Boolean);
  return {
    query,
    currentDate: plan.currentDate,
    researchQueries: plan.queries,
    requirements: plan.requirements,
    answers: searches.map((search) => search.answer).filter(Boolean),
    results: [...results.values()].slice(0, 8),
    ...(results.size ? {} : { error: errors[0] ?? "Internet search returned no usable sources." }),
  };
}

function sourceSummaries(results = []) {
  return results.slice(0, 8).map(({ title, url }) => ({ title, url }));
}
