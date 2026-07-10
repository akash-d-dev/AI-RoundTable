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
});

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
