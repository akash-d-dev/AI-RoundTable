import { describe, expect, it, vi } from "vitest";
import { MeshGateway } from "./mesh-client.js";

describe("Mesh Compare diagnostic transport", () => {
  it("routes text, JSON, and tool-loop completions through Compare", async () => {
    const client = createClient();
    const gateway = new MeshGateway({ fake: false, compareOnly: true, client });

    await expect(gateway.completeText({ model: "model-a", messages: [] })).resolves.toBe("compare output");
    await expect(gateway.completeJson({ model: "model-a", messages: [] })).resolves.toBe("compare output");
    await expect(gateway.completeWithTools({
      model: "model-a",
      messages: [],
      tools: [{ type: "function" }],
      toolChoice: "auto",
    })).resolves.toEqual({ content: "compare output", toolCalls: [] });

    expect(client.compare.create).toHaveBeenCalledTimes(3);
    expect(client.chat.completions.create).not.toHaveBeenCalled();
    expect(client.compare.create).toHaveBeenCalledWith(
      expect.objectContaining({ models: ["model-a"], skip_comparison: true }),
      expect.any(Object),
    );
  });

  it("preserves the standard chat-completion transport when disabled", async () => {
    const client = createClient();
    const gateway = new MeshGateway({ fake: false, compareOnly: false, client });

    await expect(gateway.completeText({ model: "model-a", messages: [] })).resolves.toBe("chat output");

    expect(client.chat.completions.create).toHaveBeenCalledTimes(1);
    expect(client.compare.create).not.toHaveBeenCalled();
  });

  it("surfaces per-model Compare failures", async () => {
    const client = createClient({ compareError: "compare failed" });
    const gateway = new MeshGateway({ fake: false, compareOnly: true, client });

    await expect(gateway.completeText({ model: "model-a", messages: [] })).rejects.toThrow("compare failed");
  });

  it("streams Chat Completion text deltas", async () => {
    const client = createClient();
    client.chat.completions.create.mockImplementation(() => streamOf(
      { choices: [{ delta: { content: "Hello " } }] },
      { choices: [{ delta: { content: "world" } }] },
    ));
    const gateway = new MeshGateway({ fake: false, compareOnly: false, client });
    const deltas = [];

    await expect(gateway.streamText({
      model: "model-a",
      messages: [],
      onDelta: (delta) => deltas.push(delta),
    })).resolves.toBe("Hello world");
    expect(deltas).toEqual(["Hello ", "world"]);
    expect(client.chat.completions.create).toHaveBeenCalledWith(
      expect.objectContaining({ max_tokens: 10_000, stream: true }),
      expect.any(Object),
    );
  });

  it("uses the 10k output budget for auditable responses", async () => {
    const client = createClient();
    client.chat.completions.create.mockImplementation(() => streamOf(
      { choices: [{ delta: { content: "{}" } }] },
      { choices: [{ delta: {}, finish_reason: "stop" }] },
    ));
    const gateway = new MeshGateway({ fake: false, compareOnly: false, client });

    await gateway.streamJson({ model: "model-a", messages: [] });

    expect(client.chat.completions.create).toHaveBeenCalledWith(
      expect.objectContaining({ max_tokens: 10_000, stream: true }),
      expect.any(Object),
    );
  });

  it("uses the general output budget for multi-model Compare requests", async () => {
    const client = createClient();
    client.compare.create.mockImplementation(() => streamOf(
      { event: "delta", model_id: "openai/gpt-4o-mini", data: "GPT" },
      { event: "delta", model_id: "amazon/nova-micro-v1", data: "Nova" },
    ));
    const gateway = new MeshGateway({ fake: false, client });

    await gateway.compareInitialStream({
      models: ["openai/gpt-4o-mini", "amazon/nova-micro-v1"],
      messages: [],
    });

    expect(client.compare.create).toHaveBeenCalledWith(
      expect.objectContaining({ max_tokens: 10_000 }),
      expect.any(Object),
    );
  });

  it("rejects a streamed response that ends because of the output limit", async () => {
    const client = createClient();
    client.chat.completions.create.mockImplementation(() => streamOf(
      { choices: [{ delta: { content: "Incomplete" } }] },
      { choices: [{ delta: {}, finish_reason: "length" }] },
    ));
    const gateway = new MeshGateway({ fake: false, compareOnly: false, client });

    await expect(gateway.streamText({ model: "model-a", messages: [] })).rejects.toThrow(
      "Model response exceeded the output limit before completing.",
    );
  });

  it("normalizes interleaved Compare deltas by model", async () => {
    const client = createClient();
    client.compare.create.mockImplementation(() => streamOf(
      { event: "delta", model_id: "model-a", data: "A1" },
      { event: "delta", model_id: "model-b", data: "B1" },
      { event: "delta", model_id: "model-a", data: "A2" },
    ));
    const gateway = new MeshGateway({ fake: false, client });
    const deltas = [];

    const rows = await gateway.compareInitialStream({
      models: ["model-a", "model-b"],
      messages: [],
      onDelta: (model, delta) => deltas.push([model, delta]),
    });

    expect(rows.map(({ model, content }) => [model, content])).toEqual([
      ["model-a", "A1A2"],
      ["model-b", "B1"],
    ]);
    expect(deltas).toEqual([["model-a", "A1"], ["model-b", "B1"], ["model-a", "A2"]]);
  });

  it("marks a Compare model as failed when its stream hits the output limit", async () => {
    const client = createClient();
    client.compare.create.mockImplementation(() => streamOf(
      { event: "delta", model_id: "model-a", data: "Incomplete" },
      { event: "done", model_id: "model-a", finish_reason: "length" },
    ));
    const gateway = new MeshGateway({ fake: false, client });

    const [row] = await gateway.compareInitialStream({ models: ["model-a"], messages: [] });

    expect(row).toMatchObject({
      content: "Incomplete",
      error: "Model response exceeded the output limit before completing.",
    });
  });
});

async function* streamOf(...items) {
  for (const item of items) yield item;
}

function createClient({ compareError = null } = {}) {
  return {
    compare: {
      create: vi.fn().mockResolvedValue({
        results: [{ model: "model-a", content: compareError ? "" : "compare output", error: compareError }],
      }),
    },
    chat: {
      completions: {
        create: vi.fn().mockResolvedValue({ choices: [{ message: { content: "chat output" } }] }),
      },
    },
  };
}
