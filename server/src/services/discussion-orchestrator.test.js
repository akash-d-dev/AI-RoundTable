import { describe, expect, it, vi } from "vitest";
import { MemoryStore } from "../db/memory-store.js";
import { DiscussionOrchestrator, extractStreamingJsonString } from "./discussion-orchestrator.js";

const MODELS = ["openai/gpt-4o-mini", "google/gemini-2.5-flash"];

describe("auditable stream projection", () => {
  it("extracts readable partial text without exposing the surrounding JSON", () => {
    expect(extractStreamingJsonString('{"refrained":false,"position":"First line\\nSecond', "position"))
      .toBe("First line\nSecond");
    expect(extractStreamingJsonString('{"position":"Quoted: \\"useful\\" and unicode \\u263', "position"))
      .toBe('Quoted: "useful" and unicode ');
    expect(extractStreamingJsonString('{"claims":[{"text":"hidden"}]}', "position")).toBe("");
  });

  it("publishes only readable auditable turn and summary deltas", () => {
    const store = new MemoryStore();
    const events = [];
    store.onEvent("stream-test", (event) => events.push(event));
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway: {}, retentionHours: 24 });
    const discussion = { id: "stream-test", mode: "auditable" };
    const turn = orchestrator.startTurnStream({
      discussion,
      model: MODELS[0],
      alias: "Atlas",
      round: 0,
      phase: "independent",
    });

    orchestrator.appendTurnDelta(discussion, turn, '{"refrained":false,"position":"Readable ');
    orchestrator.appendTurnDelta(discussion, turn, 'response","claims":[]}');
    const brief = orchestrator.startBriefStream(discussion);
    orchestrator.appendBriefDelta(discussion, brief, '{"outcome":"Safe ');
    orchestrator.appendBriefDelta(discussion, brief, 'summary","agreements":[]}');

    expect(events.filter((event) => event.type === "turn_delta").map((event) => event.payload.delta))
      .toEqual(["Readable ", "response"]);
    expect(events.filter((event) => event.type === "brief_delta").map((event) => event.payload.delta))
      .toEqual(["Safe ", "summary"]);
    expect(JSON.stringify(events)).not.toContain('\\"position\\"');
    expect(JSON.stringify(events)).not.toContain('\\"outcome\\"');
  });
});

function auditableContent(overrides = {}) {
  return JSON.stringify({
    refrained: false,
    position: "Position",
    claims: [],
    assumptions: [],
    uncertainties: [],
    risks: [],
    openQuestions: [],
    challengedClaimIds: [],
    strongestDisagreement: "",
    retainedDissent: "",
    newInsight: "",
    changedPosition: false,
    changeReason: "",
    ...overrides,
  });
}

describe("DiscussionOrchestrator refrain flow", () => {
  it("allows re-entry, then ends early when every regular participant refrains", async () => {
    const store = new MemoryStore();
    let organizerMessages;
    const gateway = {
      compareInitial: vi.fn(async ({ models }) => models.map((model) => ({ model, content: `Opening from ${model}` }))),
      completeText: vi.fn(async ({ model, messages }) => {
        if (messages[0].content.includes("AI Council recorder and synthesizer")) {
          organizerMessages = messages;
          return "Spoken summary.";
        }
        const round = Number(messages[0].content.match(/round (\d+)/)?.[1]);
        if (round === 1 && model === MODELS[0]) return " [[refrain]]\n";
        if (round === 1) return "A useful round-one point.";
        if (round === 2 && model === MODELS[0]) return "I am re-entering with new evidence.";
        if (round === 2) return "Another useful point.";
        return "[[REFRAIN]]";
      }),
    };
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway: gateway, retentionHours: 24 });

    const discussion = await orchestrator.create({
      question: "Which direction should we take?",
      context: "",
      mode: "regular",
      models: MODELS,
      rounds: 4,
    });
    const snapshot = await waitForTerminalSnapshot(store, discussion.id);

    expect(snapshot.discussion).toMatchObject({
      status: "completed",
      completionReason: "all_agents_refrained",
      endedAtRound: 3,
    });
    expect(snapshot.turns).toHaveLength(8);
    expect(snapshot.turns.filter((turn) => turn.payload.refrained)).toHaveLength(3);
    expect(snapshot.turns.find((turn) => turn.model === MODELS[0] && turn.round === 2)?.content).toContain("re-entering");
    expect(snapshot.turns.some((turn) => turn.round === 4)).toBe(false);
    expect(snapshot.brief.payload.outcome).toBe("Spoken summary.");
    expect(organizerMessages[1].content).not.toContain("[[REFRAIN]]");
    expect(organizerMessages[1].content).not.toContain("Refrained from speaking");
    const roundTwoPrompt = gateway.completeText.mock.calls
      .map(([input]) => input)
      .find((input) => input.model === MODELS[0] && input.messages[0].content.includes("round 2"));
    expect(roundTwoPrompt.messages[1].content).toContain("[Refrained from speaking this round]");
  });

  it("does not treat a failed response as unanimous refrain", async () => {
    const store = new MemoryStore();
    const gateway = {
      compareInitial: vi.fn(async ({ models }) => models.map((model) => ({ model, content: `Opening from ${model}` }))),
      completeText: vi.fn(async ({ model, messages }) => {
        if (messages[0].content.includes("AI Council recorder and synthesizer")) return "Summary.";
        const round = Number(messages[0].content.match(/round (\d+)/)?.[1]);
        if (round === 1 && model === MODELS[1]) throw new Error("Model unavailable");
        return "[[REFRAIN]]";
      }),
    };
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway: gateway, retentionHours: 24 });

    const discussion = await orchestrator.create({
      question: "Should this continue after one model fails?",
      context: "",
      mode: "regular",
      models: MODELS,
      rounds: 2,
    });
    const snapshot = await waitForTerminalSnapshot(store, discussion.id);

    expect(snapshot.discussion).toMatchObject({ completionReason: "all_agents_refrained", endedAtRound: 2 });
    expect(snapshot.turns.find((turn) => turn.round === 1 && turn.model === MODELS[1])?.status).toBe("failed");
    expect(snapshot.turns.filter((turn) => turn.round === 2 && turn.payload.refrained)).toHaveLength(2);
  });

  it("suppresses and accepts a regular refrain token followed by provider explanation", async () => {
    const store = new MemoryStore();
    const published = [];
    const publishEvent = store.publishEvent.bind(store);
    store.publishEvent = (discussionId, type, payload) => {
      published.push({ type, payload });
      return publishEvent(discussionId, type, payload);
    };
    const gateway = {
      compareInitialStream: vi.fn(async ({ models, onDelta }) => {
        const rows = models.map((model) => ({ model, content: `Opening from ${model}` }));
        for (const row of rows) await onDelta(row.model, row.content);
        return rows;
      }),
      streamText: vi.fn(async ({ model, messages, onDelta }) => {
        if (messages[0].content.includes("AI Council recorder and synthesizer")) {
          await onDelta?.("Opening positions were summarized.");
          return "Opening positions were summarized.";
        }
        const chunks = model === MODELS[0]
          ? [" [[ref", "rain]]", "\n\n(Note: consensus reached.)"]
          : ["[[REFRAIN]]"];
        for (const chunk of chunks) await onDelta(chunk);
        return chunks.join("");
      }),
    };
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway: gateway, retentionHours: 24 });

    const discussion = await orchestrator.create({
      question: "Has the council reached consensus?",
      context: "",
      mode: "regular",
      models: MODELS,
      rounds: 2,
    });
    const snapshot = await waitForTerminalSnapshot(store, discussion.id);

    expect(snapshot.discussion).toMatchObject({ completionReason: "all_agents_refrained", endedAtRound: 1 });
    expect(snapshot.turns.filter((turn) => turn.round === 1)).toHaveLength(2);
    expect(snapshot.turns.filter((turn) => turn.round === 1).every((turn) => turn.payload.refrained)).toBe(true);
    expect(snapshot.turns.filter((turn) => turn.round === 1).every((turn) => turn.content === "")).toBe(true);
    expect(published.filter((event) => event.type === "turn_delta" && event.payload.delta.includes("REFRAIN"))).toEqual([]);
    expect(published.filter((event) => event.type === "turn_delta" && event.payload.delta.includes("consensus reached"))).toEqual([]);
    expect(snapshot.turns.some((turn) => turn.round === 2)).toBe(false);
    expect(snapshot.brief.payload.outcome).toBe("Opening positions were summarized.");
  });

  it("supports unanimous refrain in auditable mode", async () => {
    const store = new MemoryStore();
    const opening = auditableContent({ position: "Opening position", claims: [{ id: "c1", text: "Opening claim", confidence: "high" }] });
    const gateway = {
      compareInitial: vi.fn(async ({ models }) => models.map((model) => ({ model, content: opening }))),
      completeJson: vi.fn(async ({ messages }) => {
        if (messages[0].content.includes("neutral organizer")) {
          return JSON.stringify({
            outcome: "Auditable summary.",
            agreements: [],
            disagreements: [],
            tradeOffs: [],
            assumptions: [],
            unresolvedQuestions: [],
            opinionChanges: [],
          });
        }
        return auditableContent({ refrained: true, position: "" });
      }),
    };
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway: gateway, retentionHours: 24 });

    const discussion = await orchestrator.create({
      question: "Can the audit room finish early?",
      context: "",
      mode: "auditable",
      models: MODELS,
      rounds: 3,
    });
    const snapshot = await waitForTerminalSnapshot(store, discussion.id);

    expect(snapshot.discussion).toMatchObject({ completionReason: "all_agents_refrained", endedAtRound: 1 });
    expect(snapshot.turns.filter((turn) => turn.round === 1).every((turn) => turn.payload.refrained)).toBe(true);
    expect(snapshot.brief.payload.outcome).toContain("Debate ended early in round 1");
  });

  it("normalizes common provider shape mistakes in auditable fields", async () => {
    const store = new MemoryStore();
    const opening = auditableContent({ position: "Opening position" });
    const gateway = {
      compareInitial: vi.fn(async ({ models }) => models.map((model) => ({ model, content: opening }))),
      completeJson: vi.fn(async ({ messages }) => {
        if (messages[0].content.includes("neutral organizer")) {
          return JSON.stringify({
            outcome: "Council conclusion.",
            agreements: [],
            disagreements: [],
            tradeOffs: [],
            assumptions: [],
            unresolvedQuestions: [],
            opinionChanges: [],
          });
        }
        if (messages.at(-1)?.content.includes("previous response did not match")) {
          return auditableContent({
            position: "Refined position",
            claims: [{ id: "1", text: "Normalized claim", confidence: "medium" }],
            strongestDisagreement: "Key disagreement",
            retainedDissent: "Remaining dissent",
            newInsight: "New insight",
            openQuestions: ["What evidence remains?"],
          });
        }
        return JSON.stringify({
          position: { text: "Refined position" },
          claims: [{ id: 1, text: { description: "Normalized claim" }, confidence: "certain" }],
          strongestDisagreement: { text: "Key disagreement" },
          retainedDissent: { description: "Remaining dissent" },
          newInsight: { summary: "New insight" },
          openQuestions: [{ question: "What evidence remains?" }],
        });
      }),
    };
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway: gateway, retentionHours: 24 });

    const discussion = await orchestrator.create({
      question: "Can provider shape drift be tolerated?",
      context: "",
      mode: "auditable",
      models: MODELS,
      rounds: 1,
    });
    const snapshot = await waitForTerminalSnapshot(store, discussion.id);
    const critique = snapshot.turns.find((turn) => turn.round === 1);

    expect(critique.status).toBe("completed");
    expect(critique.payload).toMatchObject({
      position: "Refined position",
      strongestDisagreement: "Key disagreement",
      retainedDissent: "Remaining dissent",
      newInsight: "New insight",
      openQuestions: ["What evidence remains?"],
    });
    expect(critique.payload.claims[0]).toMatchObject({ text: "Normalized claim", confidence: "medium" });
  });

  it("repairs malformed auditable JSON once and passes a strict provider schema", async () => {
    const store = new MemoryStore();
    const malformed = auditableContent({ position: "Keep this position", newInsight: "Insight." })
      .replace('"newInsight":"Insight."', '"newInsight":"Insight."]');
    const participantCalls = [];
    const gateway = {
      compareInitial: vi.fn(async ({ models }) => models.map((model) => ({
        model,
        content: auditableContent({ position: `Opening from ${model}` }),
      }))),
      completeJson: vi.fn(async ({ model, messages, responseFormat }) => {
        if (messages[0].content.includes("neutral organizer")) {
          return JSON.stringify({
            outcome: "Council conclusion.",
            agreements: [],
            disagreements: [],
            tradeOffs: [],
            assumptions: [],
            unresolvedQuestions: [],
            opinionChanges: [],
          });
        }
        participantCalls.push({ model, messages, responseFormat });
        if (messages.at(-1)?.content.includes("previous response did not match")) {
          return auditableContent({ position: "Keep this position", newInsight: "Insight." });
        }
        return model === MODELS[0] ? malformed : auditableContent({ position: "Peer position" });
      }),
    };
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway: gateway, retentionHours: 24 });

    const discussion = await orchestrator.create({
      question: "Can malformed output be repaired?",
      context: "",
      mode: "auditable",
      models: MODELS,
      rounds: 1,
    });
    const snapshot = await waitForTerminalSnapshot(store, discussion.id);
    const repaired = snapshot.turns.find((turn) => turn.round === 1 && turn.model === MODELS[0]);

    expect(repaired).toMatchObject({ status: "completed", payload: { position: "Keep this position", newInsight: "Insight." } });
    expect(repaired.content).not.toContain('"Insight."]');
    expect(participantCalls.filter((call) => call.model === MODELS[0])).toHaveLength(2);
    expect(participantCalls.every((call) => call.responseFormat?.json_schema?.strict === true)).toBe(true);
  });

  it("fails safely when the one schema repair attempt is still malformed", async () => {
    const store = new MemoryStore();
    const malformed = auditableContent({ position: "Raw JSON must stay hidden", newInsight: "Broken." })
      .replace('"newInsight":"Broken."', '"newInsight":"Broken."]');
    const gateway = {
      compareInitial: vi.fn(async ({ models }) => models.map((model) => ({
        model,
        content: auditableContent({ position: `Opening from ${model}` }),
      }))),
      completeJson: vi.fn(async ({ model, messages }) => {
        if (messages[0].content.includes("neutral organizer")) {
          return JSON.stringify({
            outcome: "Council conclusion.",
            agreements: [],
            disagreements: [],
            tradeOffs: [],
            assumptions: [],
            unresolvedQuestions: [],
            opinionChanges: [],
          });
        }
        return model === MODELS[0] ? malformed : auditableContent({ position: "Valid peer response" });
      }),
    };
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway: gateway, retentionHours: 24 });

    const discussion = await orchestrator.create({
      question: "Should invalid repaired JSON be exposed?",
      context: "",
      mode: "auditable",
      models: MODELS,
      rounds: 1,
    });
    const snapshot = await waitForTerminalSnapshot(store, discussion.id);
    const failed = snapshot.turns.find((turn) => turn.round === 1 && turn.model === MODELS[0]);

    expect(failed).toMatchObject({
      status: "failed",
      content: "",
      payload: {},
      error: "An error occurred while generating this model response.",
    });
    expect(JSON.stringify(failed)).not.toContain("Raw JSON must stay hidden");
  });

  it("falls back to Zod enforcement when a provider rejects JSON Schema", async () => {
    const store = new MemoryStore();
    const participantCalls = [];
    const gateway = {
      compareInitial: vi.fn(async ({ models }) => models.map((model) => ({
        model,
        content: auditableContent({ position: `Opening from ${model}` }),
      }))),
      completeJson: vi.fn(async ({ messages, responseFormat }) => {
        if (messages[0].content.includes("neutral organizer")) {
          return JSON.stringify({
            outcome: "Council conclusion.",
            agreements: [],
            disagreements: [],
            tradeOffs: [],
            assumptions: [],
            unresolvedQuestions: [],
            opinionChanges: [],
          });
        }
        participantCalls.push(responseFormat);
        if (responseFormat) throw new Error("response_format json_schema is not supported by this provider");
        return auditableContent({ position: "Validated without provider schema support" });
      }),
    };
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway: gateway, retentionHours: 24 });

    const discussion = await orchestrator.create({
      question: "Can application validation cover an unsupported provider?",
      context: "",
      mode: "auditable",
      models: MODELS,
      rounds: 1,
    });
    const snapshot = await waitForTerminalSnapshot(store, discussion.id);

    expect(snapshot.turns.filter((turn) => turn.round === 1).every((turn) => turn.status === "completed")).toBe(true);
    expect(snapshot.turns.find((turn) => turn.round === 1)?.payload.position).toBe("Validated without provider schema support");
    expect(participantCalls.filter(Boolean)).toHaveLength(2);
    expect(participantCalls.filter((format) => format === undefined)).toHaveLength(2);
  });

  it("contains a provider opening error to one safe failed turn", async () => {
    const store = new MemoryStore();
    const gateway = {
      compareInitial: vi.fn(async ({ models }) => models.map((model, index) => ({
        model,
        content: index === 0 ? "" : auditableContent({ position: "Valid opening" }),
        error: index === 0 ? '[{"code":"invalid_type","path":["strongestDisagreement"]}]' : null,
      }))),
      completeJson: vi.fn(async ({ messages }) => {
        if (messages[0].content.includes("neutral organizer")) {
          return JSON.stringify({
            outcome: "Council conclusion.",
            agreements: [],
            disagreements: [],
            tradeOffs: [],
            assumptions: [],
            unresolvedQuestions: [],
            opinionChanges: [],
          });
        }
        return auditableContent({ position: "Valid critique" });
      }),
    };
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway: gateway, retentionHours: 24 });

    const discussion = await orchestrator.create({
      question: "Should one malformed opening stop the council?",
      context: "",
      mode: "auditable",
      models: MODELS,
      rounds: 1,
    });
    const snapshot = await waitForTerminalSnapshot(store, discussion.id);
    const failedOpening = snapshot.turns.find((turn) => turn.round === 0 && turn.model === MODELS[0]);

    expect(snapshot.discussion.status).toBe("completed");
    expect(failedOpening).toMatchObject({
      status: "failed",
      error: "An error occurred while generating this model response.",
    });
    expect(failedOpening.error).not.toContain("invalid_type");
  });

  it("saves a source-linked fallback brief when the auditable organizer returns invalid JSON", async () => {
    const store = new MemoryStore();
    const opening = auditableContent({ position: "Choose the mountain route.", assumptions: ["Weather stays stable"] });
    const gateway = {
      compareInitial: vi.fn(async ({ models }) => models.map((model) => ({ model, content: opening }))),
      completeJson: vi.fn(async ({ messages }) => {
        if (messages[0].content.includes("neutral organizer")) {
          return "not valid JSON";
        }
        return auditableContent({ position: "Choose the mountain route." });
      }),
    };
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway: gateway, retentionHours: 24 });

    const discussion = await orchestrator.create({
      question: "Which route?",
      context: "",
      mode: "auditable",
      models: MODELS,
      rounds: 1,
    });
    const snapshot = await waitForTerminalSnapshot(store, discussion.id);
    const events = await store.listEvents(discussion.id);

    expect(snapshot.discussion.status).toBe("completed");
    expect(snapshot.brief.payload.outcome).toBe("An error occurred while generating the auditable summary. Completed model responses remain available above.");
    expect(snapshot.brief.payload.generationStatus).toBe("fallback");
    expect(snapshot.brief.payload.outcome).not.toContain("Organizer returned invalid JSON");
    expect(snapshot.brief.payload.assumptions).toHaveLength(2);
    const fallbackEvent = events.find((event) => event.type === "brief_fallback");
    expect(fallbackEvent?.payload.error).toBe("An error occurred while generating the auditable summary.");
    expect(fallbackEvent?.payload.error).not.toContain("invalid JSON");
  });

  it("times out a stuck regular organizer attempt and retries the summary", async () => {
    const store = new MemoryStore();
    let organizerAttempts = 0;
    const gateway = {
      compareInitial: vi.fn(async ({ models }) => models.map((model) => ({ model, content: `Opening from ${model}` }))),
      streamText: vi.fn(async ({ messages, signal, onDelta }) => {
        if (!messages[0].content.includes("AI Council recorder and synthesizer")) return "Debate response.";
        organizerAttempts += 1;
        if (organizerAttempts === 1) {
          return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true }));
        }
        await onDelta?.("Recovered summary.");
        return "Recovered summary.";
      }),
    };
    const orchestrator = new DiscussionOrchestrator({
      store,
      meshGateway: gateway,
      retentionHours: 24,
      summaryTimeoutMs: 10,
      summaryMaxAttempts: 2,
    });

    const discussion = await orchestrator.create({
      question: "Can summary generation recover?",
      context: "",
      mode: "regular",
      models: MODELS,
      rounds: 1,
    });
    const snapshot = await waitForTerminalSnapshot(store, discussion.id);
    const events = await store.listEvents(discussion.id);

    expect(snapshot.discussion.status).toBe("completed");
    expect(snapshot.brief.payload.outcome).toBe("Recovered summary.");
    expect(organizerAttempts).toBe(2);
    expect(events.find((event) => event.type === "brief_retrying")?.payload).toMatchObject({ attempt: 2, maxAttempts: 2 });
  });

  it("uses a safe terminal fallback when every regular summary attempt fails", async () => {
    const store = new MemoryStore();
    let organizerAttempts = 0;
    const gateway = {
      compareInitial: vi.fn(async ({ models }) => models.map((model) => ({ model, content: `Opening from ${model}` }))),
      streamText: vi.fn(async ({ messages }) => {
        if (!messages[0].content.includes("AI Council recorder and synthesizer")) return "Debate response.";
        organizerAttempts += 1;
        throw new Error("provider unavailable");
      }),
    };
    const orchestrator = new DiscussionOrchestrator({
      store,
      meshGateway: gateway,
      retentionHours: 24,
      summaryTimeoutMs: 10,
      summaryMaxAttempts: 2,
    });

    const discussion = await orchestrator.create({
      question: "Can summary failure terminate safely?",
      context: "",
      mode: "regular",
      models: MODELS,
      rounds: 1,
    });
    const snapshot = await waitForTerminalSnapshot(store, discussion.id);

    expect(snapshot.discussion.status).toBe("completed");
    expect(snapshot.brief.payload).toMatchObject({
      generationStatus: "fallback",
      outcome: "The final summary could not be generated after two attempts. Completed council responses remain available above.",
    });
    expect(organizerAttempts).toBe(2);
  });

  it("times out one stuck participant and continues to the organizer", async () => {
    const store = new MemoryStore();
    const gateway = {
      compareInitial: vi.fn(async ({ models }) => models.map((model) => ({ model, content: `Opening from ${model}` }))),
      streamText: vi.fn(async ({ model, messages, signal }) => {
        if (messages[0].content.includes("AI Council recorder and synthesizer")) return "Summary after participant timeout.";
        if (model === MODELS[1]) {
          return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true }));
        }
        return "Debate response.";
      }),
    };
    const orchestrator = new DiscussionOrchestrator({
      store,
      meshGateway: gateway,
      retentionHours: 24,
      participantTimeoutMs: 10,
    });

    const discussion = await orchestrator.create({
      question: "Can a slow participant block completion?",
      context: "",
      mode: "regular",
      models: MODELS,
      rounds: 1,
    });
    const snapshot = await waitForTerminalSnapshot(store, discussion.id);

    expect(snapshot.discussion.status).toBe("completed");
    expect(snapshot.turns.find((turn) => turn.round === 1 && turn.model === MODELS[1])).toMatchObject({
      status: "failed",
      error: "An error occurred while generating this model response.",
    });
    expect(snapshot.brief.payload.outcome).toBe("Summary after participant timeout.");
  });

  it("retries one failed turn in place and regenerates the final summary", async () => {
    const store = new MemoryStore();
    let failedOnce = false;
    let summaryCount = 0;
    const gateway = {
      compareInitial: vi.fn(async ({ models }) => models.map((model) => ({ model, content: `Opening from ${model}` }))),
      streamText: vi.fn(async ({ model, messages, onDelta }) => {
        if (messages[0].content.includes("AI Council recorder and synthesizer")) {
          summaryCount += 1;
          const summary = summaryCount === 1 ? "Initial summary." : "Updated summary with retried response.";
          await onDelta?.(summary);
          return summary;
        }
        if (model === MODELS[1] && !failedOnce) {
          failedOnce = true;
          throw new Error("temporary provider failure");
        }
        const content = `Recovered response from ${model}`;
        await onDelta?.(content);
        return content;
      }),
    };
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway: gateway, retentionHours: 24 });
    const createdConversation = await orchestrator.createConversation({ mode: "regular", context: "", userId: "user-1" });
    const discussion = await orchestrator.createExchange({
      conversationId: createdConversation.id,
      question: "Can a failed response be recovered?",
      context: "",
      models: MODELS,
      rounds: 1,
      tools: { internet: false },
    });
    const initial = await waitForTerminalSnapshot(store, discussion.id);
    const failedTurn = initial.turns.find((turn) => turn.status === "failed");

    const conversation = await orchestrator.retryTurn(discussion.id, failedTurn.id);
    const retriedExchange = conversation.exchanges.find((exchange) => exchange.discussion.id === discussion.id);

    expect(retriedExchange.discussion.status).toBe("completed");
    expect(retriedExchange.turns).toHaveLength(initial.turns.length);
    expect(retriedExchange.turns.find((turn) => turn.id === failedTurn.id)).toMatchObject({
      status: "completed",
      error: null,
      content: expect.stringContaining("Recovered response"),
    });
    expect(retriedExchange.brief.payload.outcome).toBe("Updated summary with retried response.");
    expect(summaryCount).toBe(2);
  });
});

describe("DiscussionOrchestrator round barriers", () => {
  it("does not start round one until the complete round-zero stream closes", async () => {
    let releaseRoundZero;
    let markRoundZeroDeltasSeen;
    const roundZeroDeltasSeen = new Promise((resolve) => {
      markRoundZeroDeltasSeen = resolve;
    });
    const roundZeroBlocked = new Promise((resolve) => {
      releaseRoundZero = resolve;
    });
    const store = new MemoryStore();
    const gateway = {
      compareInitialStream: vi.fn(async ({ models, onDelta }) => {
        for (const model of models) await onDelta(model, `Opening from ${model}`);
        markRoundZeroDeltasSeen();
        await roundZeroBlocked;
        return models.map((model) => ({ model, content: `Opening from ${model}` }));
      }),
      streamText: vi.fn(async ({ model, messages, onDelta }) => {
        if (messages[0].content.includes("AI Council recorder and synthesizer")) return "Summary.";
        const content = `Round one from ${model}`;
        await onDelta(content);
        return content;
      }),
    };
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway: gateway, retentionHours: 24 });

    const discussion = await orchestrator.create({
      question: "Wait for round zero.",
      context: "",
      mode: "regular",
      models: MODELS,
      rounds: 1,
    });
    await roundZeroDeltasSeen;

    expect(orchestrator.liveSnapshot(discussion.id).turns).toHaveLength(MODELS.length);
    expect(gateway.streamText).not.toHaveBeenCalled();

    releaseRoundZero();
    const snapshot = await waitForTerminalSnapshot(store, discussion.id);

    expect(snapshot.turns.filter((turn) => turn.round === 0)).toHaveLength(MODELS.length);
    expect(snapshot.turns.filter((turn) => turn.round === 1)).toHaveLength(MODELS.length);
    expect(snapshot.discussion.status).toBe("completed");
  });

  it("does not start the next round until every model in the current round settles", async () => {
    let releaseSlowModel;
    let markSlowModelStarted;
    const slowModelStarted = new Promise((resolve) => {
      markSlowModelStarted = resolve;
    });
    const slowModelBlocked = new Promise((resolve) => {
      releaseSlowModel = resolve;
    });
    const calls = [];
    const store = new MemoryStore();
    const gateway = {
      compareInitialStream: vi.fn(async ({ models, onDelta }) => {
        for (const model of models) await onDelta(model, `Opening from ${model}`);
        return models.map((model) => ({ model, content: `Opening from ${model}` }));
      }),
      streamText: vi.fn(async ({ model, messages, onDelta }) => {
        if (messages[0].content.includes("AI Council recorder and synthesizer")) return "Summary.";
        const round = Number(messages[0].content.match(/round (\d+)/)?.[1]);
        calls.push({ model, round });
        if (round === 1 && model === MODELS[1]) {
          markSlowModelStarted();
          await slowModelBlocked;
        }
        const content = `Round ${round} from ${model}`;
        await onDelta(content);
        return content;
      }),
    };
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway: gateway, retentionHours: 24 });

    const discussion = await orchestrator.create({
      question: "Wait for the whole round.",
      context: "",
      mode: "regular",
      models: MODELS,
      rounds: 2,
    });
    await slowModelStarted;

    expect(calls).toEqual(expect.arrayContaining(MODELS.map((model) => ({ model, round: 1 }))));
    expect(calls.some((call) => call.round === 2)).toBe(false);

    releaseSlowModel();
    const snapshot = await waitForTerminalSnapshot(store, discussion.id);

    expect(snapshot.turns.filter((turn) => turn.round === 1)).toHaveLength(MODELS.length);
    expect(snapshot.turns.filter((turn) => turn.round === 2)).toHaveLength(MODELS.length);
    expect(snapshot.discussion.status).toBe("completed");
  });
});

describe("DiscussionOrchestrator context compaction", () => {
  it("compacts after an exchange crosses 80k and emits lifecycle events before completion", async () => {
    const store = new MemoryStore();
    const gateway = {
      compareInitialStream: vi.fn(async ({ models, onDelta }) => {
        const rows = models.map((model) => ({ model, content: `Opening from ${model}: ${"o".repeat(10_000)}` }));
        for (const row of rows) await onDelta(row.model, row.content);
        return rows;
      }),
      streamText: vi.fn(async ({ model, messages, onDelta }) => {
        const content = messages[0].content.includes("AI Council recorder and synthesizer")
          ? "Discussion summary."
          : `Debate from ${model}: ${"d".repeat(10_000)}`;
        await onDelta?.(content);
        return content;
      }),
      completeText: vi.fn(async () => "Goals:\nPreserve the earlier large exchange."),
    };
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway: gateway, retentionHours: 24 });
    const conversation = await orchestrator.createConversation({ mode: "regular", context: "", userId: "user-1" });
    await seedLargeCompletedExchange(store, conversation.id);

    const discussion = await orchestrator.createExchange({
      conversationId: conversation.id,
      question: "Continue with compacted context.",
      context: "",
      models: MODELS,
      rounds: 1,
      tools: { internet: false },
    });
    await waitForTerminalSnapshot(store, discussion.id);

    const savedConversation = await store.getConversation(conversation.id);
    const events = await store.listEvents(discussion.id);
    expect(savedConversation).toMatchObject({ compactedThroughExchange: 1, compactionCount: 1, contextStatus: "ready" });
    expect(savedConversation.contextTokens).toBeLessThan(50_000);
    expect(events.map((event) => event.type)).toEqual(expect.arrayContaining([
      "context_compaction_started",
      "context_compaction_completed",
      "context_usage_updated",
      "discussion_completed",
    ]));
    expect(events.findIndex((event) => event.type === "context_compaction_completed"))
      .toBeLessThan(events.findIndex((event) => event.type === "discussion_completed"));
  });
});

describe("DiscussionOrchestrator cancellation", () => {
  it("retains the stopped exchange and ignores a late provider response", async () => {
    let resolveInitial;
    const initialResponse = new Promise((resolve) => {
      resolveInitial = resolve;
    });
    const store = new MemoryStore();
    const gateway = {
      compareInitial: vi.fn(() => initialResponse),
    };
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway: gateway, retentionHours: 24 });
    const conversation = await orchestrator.createConversation({ mode: "regular", context: "", userId: "user-1" });
    const discussion = await orchestrator.createExchange({
      conversationId: conversation.id,
      question: "Can this be cancelled immediately?",
      context: "",
      models: MODELS,
      rounds: 2,
    });
    await waitForStatus(store, discussion.id, "running");

    await orchestrator.cancel(discussion.id);

    expect(await store.getDiscussion(discussion.id)).toMatchObject({ status: "cancelled", completionReason: "user_stopped" });
    expect(await store.listTurns(discussion.id)).toEqual([]);
    expect((await store.listEvents(discussion.id)).some((event) => event.type === "discussion_cancelled")).toBe(true);
    expect(await store.getBrief(discussion.id)).toBeNull();
    expect(await store.getConversation(conversation.id)).toMatchObject({ id: conversation.id });

    resolveInitial(MODELS.map((model) => ({ model, content: `Late response from ${model}` })));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(await store.getDiscussion(discussion.id)).toMatchObject({ status: "cancelled" });
    expect(await store.listTurns(discussion.id)).toEqual([]);
    expect((await store.listEvents(discussion.id)).filter((event) => event.type === "turn_completed")).toEqual([]);
    expect(await store.getBrief(discussion.id)).toBeNull();
  });

  it("persists visible partial Regular text and excludes it from the next exchange context", async () => {
    let releaseInitial;
    let markDeltaSeen;
    const deltaSeen = new Promise((resolve) => {
      markDeltaSeen = resolve;
    });
    const initialBlocked = new Promise((resolve) => {
      releaseInitial = resolve;
    });
    const store = new MemoryStore();
    const gateway = {
      compareInitialStream: vi.fn(async ({ models, onDelta }) => {
        await onDelta(models[0], "Visible partial answer");
        markDeltaSeen();
        await initialBlocked;
        return models.map((model) => ({ model, content: `Late complete answer from ${model}` }));
      }),
    };
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway: gateway, retentionHours: 24 });
    const conversation = await orchestrator.createConversation({ mode: "regular", context: "", userId: "user-1" });
    const discussion = await orchestrator.createExchange({
      conversationId: conversation.id,
      question: "First stopped question",
      context: "",
      models: MODELS,
      rounds: 2,
    });
    await deltaSeen;

    expect(orchestrator.liveSnapshot(discussion.id).turns).toEqual([
      expect.objectContaining({ model: MODELS[0], status: "streaming", content: "Visible partial answer" }),
      expect.objectContaining({ model: MODELS[1], status: "streaming", content: "" }),
    ]);

    const result = await orchestrator.cancel(discussion.id);

    expect(result.snapshot.discussion.status).toBe("cancelled");
    expect(result.snapshot.turns).toHaveLength(1);
    expect(result.snapshot.turns[0]).toMatchObject({
      model: MODELS[0],
      status: "stopped",
      content: "Visible partial answer",
    });

    const next = await orchestrator.createExchange({
      conversationId: conversation.id,
      question: "Continue from what was completed",
      context: "",
      models: MODELS,
      rounds: 1,
    });
    expect(next.context).toContain("User: First stopped question");
    expect(next.context).not.toContain("Visible partial answer");

    await orchestrator.cancel(next.id);
    releaseInitial();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await store.listTurns(discussion.id)).filter((turn) => turn.status === "completed")).toEqual([]);
  });

  it("keeps three completed rounds and skips round four plus summary after Stop", async () => {
    let releaseRoundFour;
    const roundFourBlocked = new Promise((resolve) => {
      releaseRoundFour = resolve;
    });
    const store = new MemoryStore();
    const gateway = {
      compareInitialStream: vi.fn(async ({ models, onDelta }) => {
        for (const model of models) await onDelta(model, `Opening ${model}`);
        return models.map((model) => ({ model, content: `Opening ${model}` }));
      }),
      streamText: vi.fn(async ({ model, messages, onDelta }) => {
        if (messages[0].content.includes("AI Council recorder and synthesizer")) {
          throw new Error("Organizer must not start after Stop");
        }
        const round = Number(messages[0].content.match(/round (\d+)/)?.[1]);
        if (round === 4) {
          await roundFourBlocked;
          return `Late round four from ${model}`;
        }
        const content = `Round ${round} from ${model}`;
        await onDelta(content);
        return content;
      }),
    };
    const orchestrator = new DiscussionOrchestrator({ store, meshGateway: gateway, retentionHours: 24 });
    const discussion = await orchestrator.create({
      question: "Stop after three rounds",
      context: "",
      mode: "regular",
      models: MODELS,
      rounds: 4,
    });
    await waitFor(async () => orchestrator.liveSnapshot(discussion.id).turns.every((turn) => turn.round === 4)
      && orchestrator.liveSnapshot(discussion.id).turns.length === MODELS.length);

    const result = await orchestrator.cancel(discussion.id);

    expect(result.snapshot.discussion).toMatchObject({ status: "cancelled", endedAtRound: 3 });
    expect(result.snapshot.turns).toHaveLength(8);
    expect(result.snapshot.turns.some((turn) => turn.round === 4)).toBe(false);
    expect(result.snapshot.brief).toBeNull();

    releaseRoundFour();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await store.listTurns(discussion.id)).some((turn) => turn.round === 4)).toBe(false);
  });
});

async function waitForTerminalSnapshot(store, discussionId) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const snapshot = await store.snapshot(discussionId);
    if (["completed", "failed", "cancelled"].includes(snapshot.discussion.status)) return snapshot;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("Discussion did not reach a terminal state.");
}

async function seedLargeCompletedExchange(store, conversationId) {
  const exchanges = [
    { index: 1, id: "large-history", question: "Large prior question", content: "x".repeat(180_000) },
    { index: 2, id: "recent-history", question: "Recent prior question", content: "Keep this exchange raw." },
  ];
  for (const exchange of exchanges) {
    const createdAt = `2026-07-11T00:00:0${exchange.index}.000Z`;
    await store.createDiscussion({
      id: `${exchange.id}-discussion`,
      conversationId,
      exchangeIndex: exchange.index,
      userId: "user-1",
      question: exchange.question,
      context: "",
      mode: "regular",
      models: MODELS,
      tools: { internet: false },
      rounds: 1,
      status: "completed",
      completionReason: "round_limit_reached",
      endedAtRound: 1,
      error: null,
      createdAt,
      updatedAt: createdAt,
      expiresAt: null,
    });
    await store.addTurn({
      id: `${exchange.id}-turn`,
      discussionId: `${exchange.id}-discussion`,
      model: MODELS[0],
      alias: "Atlas",
      round: 0,
      phase: "independent",
      status: "completed",
      content: exchange.content,
      payload: { text: exchange.content },
      latencyMs: 1,
      error: null,
      createdAt,
    });
  }
}

async function waitForStatus(store, discussionId, status) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if ((await store.getDiscussion(discussionId))?.status === status) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`Discussion did not reach ${status}.`);
}

async function waitFor(predicate) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("Condition was not reached.");
}
