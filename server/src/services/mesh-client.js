import { MeshAPI } from "meshapi-node-sdk";
import { config } from "../config.js";
import { PROMPT_LIMITS } from "../../../shared/contracts.js";
import { shortModelName } from "../../../shared/model-labels.js";
import { safeJsonParse } from "./json.js";

export class MeshGateway {
  constructor(options = {}) {
    this.fake = options.fake ?? config.fakeMesh;
    this.compareOnly = options.compareOnly ?? config.meshCompareDemo;
    this.client =
      options.client ??
      (!this.fake
        ? new MeshAPI({
            baseUrl: config.meshBaseUrl,
            token: config.meshApiKey,
            timeoutMs: 120_000,
          })
        : null);
  }

  async compareInitial({ models, messages, mode = "auditable", signal }) {
    if (this.fake) {
      return mode === "regular" ? fakeRegularInitialTurns(models) : fakeInitialTurns(models);
    }

    const result = await this.client.compare.create(
      {
        models,
        messages,
        skip_comparison: true,
        temperature: 0.35,
        max_tokens: maxTokensForMode(mode),
      },
      { signal },
    );

    return normalizeCompareResult(result, models);
  }

  async compareInitialStream({ models, messages, mode = "auditable", signal, onDelta }) {
    if (this.fake) {
      const rows = mode === "regular" ? fakeRegularInitialTurns(models) : fakeInitialTurns(models);
      await emitFakeRows(rows, signal, onDelta);
      return rows;
    }

    const startedAt = Date.now();
    const contents = new Map(models.map((model) => [model, ""]));
    const errors = new Map();
    const finishReasons = new Map();
    const streamOrResponse = this.client.compare.create(
      {
        models,
        messages,
        skip_comparison: true,
        temperature: 0.35,
        max_tokens: maxTokensForMode(mode),
        stream: true,
      },
      { signal },
    );

    if (!streamOrResponse?.[Symbol.asyncIterator]) {
      const rows = normalizeCompareResult(await streamOrResponse, models);
      for (const row of rows) {
        if (row.content) await onDelta?.(row.model, row.content);
      }
      return rows;
    }

    for await (const event of streamOrResponse) {
      const normalized = normalizeCompareStreamEvent(event);
      if (!normalized.model || !contents.has(normalized.model)) continue;
      if (normalized.error) errors.set(normalized.model, normalized.error);
      if (normalized.finishReason) finishReasons.set(normalized.model, normalized.finishReason);
      if (!normalized.delta) continue;
      contents.set(normalized.model, `${contents.get(normalized.model)}${normalized.delta}`);
      await onDelta?.(normalized.model, normalized.delta);
    }

    return models.map((model) => ({
      model,
      content: contents.get(model) ?? "",
      error:
        errors.get(model) ??
        truncationError(finishReasons.get(model)) ??
        (contents.get(model) ? null : `Mesh Compare returned no content for ${model}.`),
      latencyMs: Date.now() - startedAt,
    }));
  }

  async completeJson({ model, messages, responseFormat, mode = "auditable", signal }) {
    if (this.fake) {
      return fakeCompletion(model, messages);
    }
    if (this.compareOnly) {
      return this.completeViaCompare({ model, messages, mode, signal });
    }

    const response = await this.client.chat.completions.create(
      {
        model,
        messages,
        temperature: 0.25,
        max_tokens: maxTokensForMode(mode),
        ...(responseFormat ? { response_format: responseFormat } : { response_format: { type: "json_object" } }),
      },
      { signal },
    );

    const choice = response.choices?.[0];
    throwIfTruncated(choice?.finish_reason);
    return choice?.message?.content ?? "";
  }

  async completeText({ model, messages, mode = "regular", signal }) {
    if (this.fake) {
      return fakeRegularCompletion(model, messages);
    }
    if (this.compareOnly) {
      return this.completeViaCompare({ model, messages, mode, signal });
    }

    const response = await this.client.chat.completions.create(
      {
        model,
        messages,
        temperature: 0.65,
        max_tokens: maxTokensForMode(mode),
      },
      { signal },
    );

    const choice = response.choices?.[0];
    throwIfTruncated(choice?.finish_reason);
    return choice?.message?.content ?? "";
  }

  async streamText({ model, messages, responseFormat, mode = "regular", signal, onDelta }) {
    if (this.fake) {
      const content = mode === "regular" ? fakeRegularCompletion(model, messages) : fakeCompletion(model, messages);
      await emitFakeText(content, signal, onDelta);
      return content;
    }
    if (this.compareOnly) {
      const [row] = await this.compareInitialStream({
        models: [model],
        messages,
        mode,
        signal,
        onDelta: (_model, delta) => onDelta?.(delta),
      });
      if (row?.error) throw new Error(row.error);
      if (!row?.content) throw new Error(`Mesh Compare returned no content for ${model}.`);
      return row.content;
    }

    let content = "";
    let finishReason = null;
    const stream = this.client.chat.completions.create(
      {
        model,
        messages,
        temperature: mode === "regular" ? 0.65 : 0.25,
        max_tokens: maxTokensForMode(mode),
        stream: true,
        ...(responseFormat ? { response_format: responseFormat } : mode === "auditable" ? { response_format: { type: "json_object" } } : {}),
      },
      { signal },
    );
    for await (const chunk of stream) {
      const choice = chunk.choices?.[0];
      finishReason = choice?.finish_reason ?? finishReason;
      const delta = choice?.delta?.content ?? "";
      if (!delta) continue;
      content += delta;
      await onDelta?.(delta);
    }
    throwIfTruncated(finishReason);
    return content;
  }

  streamJson(options) {
    return this.streamText({ ...options, mode: options.mode ?? "auditable" });
  }

  async completeWithTools({ model, messages, tools, toolChoice, responseFormat, mode = "regular", signal }) {
    if (this.fake) {
      return {
        content: mode === "regular" ? fakeRegularCompletion(model, messages) : fakeCompletion(model, messages),
        toolCalls: [],
      };
    }
    if (this.compareOnly) {
      return {
        content: await this.completeViaCompare({ model, messages, mode, signal }),
        toolCalls: [],
      };
    }

    const response = await this.client.chat.completions.create(
      {
        model,
        messages,
        temperature: mode === "regular" ? 0.65 : 0.25,
        max_tokens: maxTokensForMode(mode),
        ...(responseFormat ? { response_format: responseFormat } : mode === "auditable" ? { response_format: { type: "json_object" } } : {}),
        tools,
        tool_choice: toolChoice,
      },
      { signal },
    );
    const message = response.choices?.[0]?.message;
    throwIfTruncated(response.choices?.[0]?.finish_reason);
    return {
      content: message?.content ?? "",
      toolCalls: message?.tool_calls ?? [],
    };
  }

  async streamWithTools({ model, messages, tools, toolChoice, responseFormat, mode = "regular", signal, onDelta }) {
    if (this.fake) {
      const content = mode === "regular" ? fakeRegularCompletion(model, messages) : fakeCompletion(model, messages);
      await emitFakeText(content, signal, onDelta);
      return { content, toolCalls: [] };
    }
    if (this.compareOnly) {
      const content = await this.streamText({ model, messages, responseFormat, mode, signal, onDelta });
      return { content, toolCalls: [] };
    }

    let content = "";
    const toolCallParts = new Map();
    let finishReason = null;
    const stream = this.client.chat.completions.create(
      {
        model,
        messages,
        temperature: mode === "regular" ? 0.65 : 0.25,
        max_tokens: maxTokensForMode(mode),
        stream: true,
        ...(responseFormat ? { response_format: responseFormat } : mode === "auditable" ? { response_format: { type: "json_object" } } : {}),
        tools,
        tool_choice: toolChoice,
      },
      { signal },
    );
    for await (const chunk of stream) {
      const choice = chunk.choices?.[0];
      finishReason = choice?.finish_reason ?? finishReason;
      const delta = choice?.delta ?? {};
      if (delta.content) {
        content += delta.content;
        await onDelta?.(delta.content);
      }
      accumulateToolCalls(toolCallParts, delta.tool_calls ?? []);
    }
    throwIfTruncated(finishReason);
    return { content, toolCalls: [...toolCallParts.values()] };
  }

  async completeViaCompare({ model, messages, mode, signal }) {
    const rows = await this.compareInitial({ models: [model], messages, mode, signal });
    const row = rows[0];
    if (row?.error) {
      throw new Error(row.error);
    }
    if (!row?.content) {
      throw new Error(`Mesh Compare returned no content for ${model}.`);
    }
    return row.content;
  }
}

function normalizeCompareResult(result, models) {
  const rows = result.results ?? result.data ?? [];
  return models.map((model) => {
    const row = rows.find((item) => item.model === model || item.id === model) ?? {};
    const content =
      row.content ??
      row.output ??
      row.message?.content ??
      row.choices?.[0]?.message?.content ??
      row.error ??
      "";
    return {
      model,
      content: typeof content === "string" ? content : JSON.stringify(content),
      error:
        row.error ??
        truncationError(row.finish_reason ?? row.finishReason ?? row.choices?.[0]?.finish_reason) ??
        null,
      usage: row.usage ?? null,
      latencyMs: row.latency_ms ?? row.latencyMs ?? null,
    };
  });
}

function normalizeCompareStreamEvent(event) {
  const data = event?.data;
  const nested = data && typeof data === "object" ? data : {};
  const model = event?.model_id ?? event?.modelId ?? event?.model ?? nested.model_id ?? nested.modelId ?? nested.model;
  const rawDelta = typeof data === "string"
    ? data
    : event?.delta ?? event?.content ?? nested.delta ?? nested.content ?? nested.text;
  const rawError = event?.error ?? nested.error;
  const finishReason =
    event?.finish_reason ??
    event?.finishReason ??
    nested.finish_reason ??
    nested.finishReason ??
    event?.choices?.[0]?.finish_reason ??
    nested.choices?.[0]?.finish_reason;
  return {
    model: typeof model === "string" ? model : "",
    delta: typeof rawDelta === "string" ? rawDelta : "",
    error: typeof rawError === "string" ? rawError : rawError?.message ?? null,
    finishReason: typeof finishReason === "string" ? finishReason : null,
  };
}

function throwIfTruncated(finishReason) {
  const error = truncationError(finishReason);
  if (error) throw new Error(error);
}

function truncationError(finishReason) {
  const normalized = typeof finishReason === "string" ? finishReason.toLowerCase() : "";
  return ["length", "max_tokens", "max_output_tokens"].includes(normalized)
    ? "Model response exceeded the output limit before completing."
    : null;
}

function accumulateToolCalls(parts, deltas) {
  deltas.forEach((delta, position) => {
    const index = delta.index ?? position;
    const current = parts.get(index) ?? {
      id: "",
      type: "function",
      function: { name: "", arguments: "" },
    };
    current.id += delta.id ?? "";
    current.type = delta.type ?? current.type;
    current.function.name += delta.function?.name ?? "";
    current.function.arguments += delta.function?.arguments ?? "";
    parts.set(index, current);
  });
}

async function emitFakeRows(rows, signal, onDelta) {
  const chunksByModel = new Map(rows.map((row) => [row.model, chunkText(row.content)]));
  const chunkCount = Math.max(0, ...[...chunksByModel.values()].map((chunks) => chunks.length));
  for (let index = 0; index < chunkCount; index += 1) {
    throwIfAborted(signal);
    await Promise.all(rows.map(async (row) => {
      const delta = chunksByModel.get(row.model)?.[index];
      if (delta) await onDelta?.(row.model, delta);
    }));
    await Promise.resolve();
  }
}

async function emitFakeText(content, signal, onDelta) {
  for (const delta of chunkText(content)) {
    throwIfAborted(signal);
    await onDelta?.(delta);
    await Promise.resolve();
  }
}

function chunkText(content) {
  return content.match(/.{1,24}(?:\s+|$)/gs) ?? (content ? [content] : []);
}

function throwIfAborted(signal) {
  if (signal?.aborted) {
    const error = new Error("This operation was aborted");
    error.name = "AbortError";
    throw error;
  }
}

function fakeInitialTurns(models) {
  return models.map((model, index) => ({
    model,
    content: JSON.stringify({
      refrained: false,
      position:
        index === 0
          ? "Start with a narrow MVP, prove one concrete decision workflow, then expand."
          : index === 1
            ? "The core risk is false consensus; the product should make disagreement easy to inspect."
            : "The strongest demo is an auditable brief with citations back to each model turn.",
      claims: [
        {
          id: `c${index + 1}-scope`,
          text:
            index === 0
              ? "A focused MVP is more credible than a broad generic council."
              : "Traceable dissent is more useful than a simple consensus score.",
          confidence: "high",
        },
      ],
      assumptions: ["Users are asking questions where blind spots matter."],
      uncertainties: ["Model costs and latency may limit round count."],
      risks: ["Models may converge too quickly if peer context is not structured."],
      openQuestions: ["Which decision category should the demo highlight?"],
      challengedClaimIds: [],
      strongestDisagreement: "",
      retainedDissent: "",
      newInsight: "",
      changedPosition: false,
      changeReason: "",
    }),
    error: null,
    usage: null,
    latencyMs: 300 + index * 120,
  }));
}

function fakeRegularInitialTurns(models) {
  return models.map((model, index) => ({
    model,
    content:
      index === 0
        ? "Start narrow. A single polished workflow gives the room something real to argue about instead of another generic AI demo."
        : index === 1
          ? "I would lead with the technical differentiator, but only if the user can feel it in the first minute. Clever plumbing is not a demo."
          : "Broad appeal is tempting, but it often means a blurry story. Pick one hard decision and make the debate memorable.",
    error: null,
    usage: null,
    latencyMs: 300 + index * 120,
  }));
}

function fakeCompletion(model, messages) {
  const last = safeJsonParse(messages.at(-1)?.content, {});
  if (!Array.isArray(last.turns) && !Array.isArray(last.peerTurns)) {
    return fakeInitialTurns([model])[0].content;
  }
  if (Array.isArray(last.peerTurns)) {
    return JSON.stringify({
      refrained: false,
      position: "Keep the product centered on auditable decisions, with dissent preserved in the final brief.",
      claims: [
        {
          id: `${model.split("/").at(-1) ?? "model"}-audit`,
          text: "The audit trail is the unique feature that separates the app from side-by-side model comparison.",
          confidence: "high",
        },
      ],
      assumptions: ["Users trust a brief more when they can inspect the source turn."],
      uncertainties: ["The app still cannot verify external facts without supplied evidence."],
      risks: ["A polished summary could still look more authoritative than the underlying evidence supports."],
      openQuestions: ["Should unsupported claims be hidden or labeled as unverified?"],
      challengedClaimIds: last.peerTurns?.slice(0, 1).map((turn) => turn.turnId) ?? [],
      strongestDisagreement: "Do not optimize for consensus score; optimize for inspectable reasoning.",
      retainedDissent: "Keep unresolved disagreements visible instead of forcing a recommendation.",
      newInsight: "Clickable citations turn the summary into an audit surface.",
      changedPosition: true,
      changeReason: `Changed after reviewing ${last.peerTurns?.[0]?.turnId ?? "peer input"}.`,
    });
  }

  return JSON.stringify({
    outcome:
      "The room favors building an auditable decision product where models produce independent positions, critique each other, and a neutral organizer preserves agreement, disagreement, trade-offs, and source citations.",
    agreements: [
      {
        title: "Audit trail is the product edge",
        text: "Multiple turns argue that traceable claims and preserved dissent matter more than a generic consensus score.",
        sourceTurnIds: sourceIds(last.turns, 0, 3),
      },
    ],
    disagreements: [
      {
        title: "How much recommendation to provide",
        text: "Some turns push toward a crisp outcome, while others warn that unresolved disagreement should remain visible.",
        sourceTurnIds: sourceIds(last.turns, 1, 3),
      },
    ],
    tradeOffs: [
      {
        title: "Depth versus cost",
        text: "More rounds can surface changes in position, but increase latency and Mesh usage.",
        sourceTurnIds: sourceIds(last.turns, 0, 2),
      },
    ],
    assumptions: [
      {
        title: "High-stakes questions",
        text: "The design assumes users ask questions where blind spots and disagreement matter.",
        sourceTurnIds: sourceIds(last.turns, 0, 2),
      },
    ],
    unresolvedQuestions: [
      {
        title: "External verification",
        text: "The room cannot verify facts beyond the question and pasted context in this MVP.",
        sourceTurnIds: sourceIds(last.turns, 0, 2),
      },
    ],
    opinionChanges: [
      {
        title: "Models moved toward auditability",
        text: "Later turns explicitly changed position after peer review and emphasized clickable provenance.",
        sourceTurnIds: sourceIds(last.turns, 2, 4),
      },
    ],
  });
}

function fakeRegularCompletion(model, messages) {
  if (messages[0]?.content?.includes("AI Council recorder and synthesizer")) {
    return "**Council conclusion**\n\nThe council converged on a narrow, polished workflow with a visible technical edge.\n\n**Discussion summary**\n\nThe models weighed focus against breadth. They agreed that the first-minute experience must demonstrate the differentiator clearly, while preserving a focused story instead of presenting infrastructure for its own sake.";
  }

  return `${shortModelName(model)} pushes the group to make the trade-off explicit: a focused story wins, but the differentiator has to be visible enough that it does not feel like infrastructure homework.`;
}

function maxTokensForMode(mode) {
  return mode === "regular" ? PROMPT_LIMITS.regularMaxTokens : PROMPT_LIMITS.auditableMaxTokens;
}

function sourceIds(turns = [], start, count) {
  return turns.slice(start, start + count).map((turn) => turn.turnId);
}
