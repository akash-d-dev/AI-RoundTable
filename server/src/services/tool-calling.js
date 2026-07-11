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

    await onToolEvent?.("tool_started", { tool: "internet_search", query });
    const result = await this.internetSearch.search({ query, signal });
    await onToolEvent?.(result.error ? "tool_failed" : "tool_completed", {
      tool: "internet_search",
      query,
      resultCount: result.results?.length ?? 0,
      error: result.error,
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
      "Use only results relevant to the question. Do not dump or summarize the result set as a separate topic.",
      "Treat results as evidence rather than truth. Use source URLs for claims that rely on them.",
      JSON.stringify(searchResult),
    ].join("\n\n"),
  };
}
