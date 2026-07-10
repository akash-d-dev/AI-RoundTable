import { safeJsonParse } from "./json.js";
import { INTERNET_SEARCH_TOOL } from "./internet-search.js";

const MAX_SEARCHES_PER_MODEL = 2;

export class ToolCallingService {
  constructor({ meshGateway, internetSearch, maxSearchesPerModel = MAX_SEARCHES_PER_MODEL }) {
    this.meshGateway = meshGateway;
    this.internetSearch = internetSearch;
    this.maxSearchesPerModel = maxSearchesPerModel;
  }

  async complete({ model, messages, mode, responseFormat, signal, onToolEvent }) {
    const nextMessages = [...messages];
    let searchesUsed = 0;
    let toolsAllowed = true;

    while (true) {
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
