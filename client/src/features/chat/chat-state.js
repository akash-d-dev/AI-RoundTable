import { DEFAULT_MODELS, MODEL_LIMITS, ROUND_LIMITS, filterSupportedParticipantModels } from "../../../../shared/contracts.js";
import { createCollapseState } from "./collapse-state.js";
import { createToolAccessState } from "./tool-access-state.js";

export const CHAT_MODES = ["regular", "auditable"];

export function createWorkspace() {
  return {
    context: "",
    conversation: null,
    conversationId: null,
    error: "",
    errorCode: "",
    input: "",
    isLoading: false,
    isSubmitting: false,
    liveTurns: {},
    liveBriefs: {},
    researchActivity: {},
    rounds: 2,
    selectedModels: [...DEFAULT_MODELS],
    collapseState: createCollapseState(),
    toolAccess: createToolAccessState(),
  };
}

export function createHistoryState() {
  return {
    error: "",
    hasLoaded: false,
    isLoading: false,
    items: [],
    nextCursor: null,
  };
}

export function createChatState() {
  return {
    drawerOpen: false,
    histories: Object.fromEntries(CHAT_MODES.map((mode) => [mode, createHistoryState()])),
    mode: "regular",
    workspaces: Object.fromEntries(CHAT_MODES.map((mode) => [mode, createWorkspace()])),
  };
}

export function resetWorkspace(workspace) {
  return {
    ...createWorkspace(),
    context: workspace?.context ?? "",
    rounds: clampRounds(workspace?.rounds ?? 2),
    selectedModels: normalizeParticipantSelection(workspace?.selectedModels),
    collapseState: workspace?.collapseState ?? createCollapseState(),
    toolAccess: workspace?.toolAccess ?? createToolAccessState(),
  };
}

export function applyConversationSnapshot(workspace, snapshot) {
  const latestDiscussion = snapshot?.exchanges?.at(-1)?.discussion;
  return {
    ...workspace,
    conversation: snapshot,
    conversationId: snapshot?.conversation?.id ?? workspace.conversationId,
    error: "",
    errorCode: "",
    isLoading: false,
    isSubmitting: false,
    rounds: clampRounds(latestDiscussion?.rounds ?? workspace.rounds),
    selectedModels: normalizeParticipantSelection(latestDiscussion?.models ?? workspace.selectedModels),
    toolAccess: {
      ...createToolAccessState(),
      ...(latestDiscussion?.tools ?? workspace.toolAccess),
    },
  };
}

export function clampRounds(rounds) {
  const value = Number.isFinite(rounds) ? Math.trunc(rounds) : ROUND_LIMITS.min;
  return Math.max(ROUND_LIMITS.min, Math.min(ROUND_LIMITS.max, value));
}

export function normalizeParticipantSelection(models) {
  const selected = filterSupportedParticipantModels(models ?? DEFAULT_MODELS);
  if (selected.length >= MODEL_LIMITS.min) return selected;
  for (const model of DEFAULT_MODELS) {
    if (!selected.includes(model)) selected.push(model);
    if (selected.length >= MODEL_LIMITS.min) break;
  }
  return selected;
}

export function startOptimisticExchange(workspace, discussion) {
  const conversation = workspace.conversation ?? {
    conversation: {
      id: null,
      mode: discussion.mode,
      baseContext: discussion.context ?? "",
      memory: "",
    },
    exchanges: [],
  };
  return {
    ...workspace,
    conversation: {
      ...conversation,
      exchanges: [
        ...conversation.exchanges,
        { discussion, turns: [], brief: null },
      ],
    },
    error: "",
    errorCode: "",
    input: "",
    isSubmitting: true,
  };
}

export function failOptimisticExchange(workspace, discussionId, { error, errorCode, input }) {
  const exchanges = workspace.conversation?.exchanges.filter(
    (exchange) => exchange.discussion.id !== discussionId,
  ) ?? [];
  const conversation = exchanges.length || workspace.conversationId
    ? { ...workspace.conversation, exchanges }
    : null;
  return {
    ...workspace,
    conversation,
    error,
    errorCode,
    input,
    isSubmitting: false,
  };
}

export function stopDiscussion(workspace, discussionId) {
  const exchange = workspace.conversation?.exchanges?.find((row) => row.discussion.id === discussionId);
  if (!exchange) return workspace;
  const mode = workspace.conversation?.conversation?.mode;
  const liveTurns = Object.values(workspace.liveTurns[discussionId] ?? {});
  const stoppedTurns = mode === "regular"
    ? liveTurns
      .filter((turn) => turn.content?.trim())
      .map((turn) => ({ ...turn, status: "stopped", payload: { text: turn.content, refrained: false } }))
    : [];
  const mergedTurns = upsertTurns(exchange.turns, stoppedTurns);
  const liveBrief = workspace.liveBriefs[discussionId];
  const stoppedBrief = mode === "regular" && liveBrief?.content?.trim()
    ? { status: "stopped", payload: emptyBriefPayload(liveBrief.content) }
    : exchange.brief;
  return updateExchange({
    ...workspace,
    liveTurns: omitKey(workspace.liveTurns, discussionId),
    liveBriefs: omitKey(workspace.liveBriefs, discussionId),
    error: "",
    errorCode: "",
    isLoading: false,
    isSubmitting: false,
  }, discussionId, (current) => ({
    ...current,
    discussion: { ...current.discussion, status: "cancelled", completionReason: "user_stopped" },
    turns: mergedTurns,
    brief: stoppedBrief,
  }));
}

export function applyStreamEvent(workspace, discussionId, event) {
  const exchange = workspace.conversation?.exchanges?.find((row) => row.discussion.id === discussionId);
  if (!exchange) return workspace;
  if (exchange.discussion.status === "cancelled" && event.type !== "discussion_cancelled") {
    return workspace;
  }

  if (["tool_started", "tool_completed", "tool_failed"].includes(event.type)) {
    const current = workspace.researchActivity[discussionId] ?? { queries: [], sources: [] };
    const sources = mergeSources(current.sources, event.data.sources);
    return {
      ...workspace,
      researchActivity: {
        ...workspace.researchActivity,
        [discussionId]: {
          ...current,
          currentDate: event.data.currentDate ?? current.currentDate,
          queries: event.data.queries ?? current.queries,
          sources,
          resultCount: Math.max(current.resultCount ?? 0, event.data.resultCount ?? 0, sources.length),
          cached: event.data.cached ?? current.cached,
          status: {
            tool_started: "searching",
            tool_completed: "completed",
            tool_failed: "failed",
          }[event.type],
        },
      },
    };
  }

  if (event.type === "stream_snapshot") {
    return {
      ...workspace,
      liveTurns: {
        ...workspace.liveTurns,
        [discussionId]: Object.fromEntries((event.data.turns ?? []).map((turn) => [turn.id, turn])),
      },
      liveBriefs: event.data.brief
        ? { ...workspace.liveBriefs, [discussionId]: event.data.brief }
        : omitKey(workspace.liveBriefs, discussionId),
    };
  }
  if (event.type === "turn_started") {
    return {
      ...workspace,
      liveTurns: {
        ...workspace.liveTurns,
        [discussionId]: { ...(workspace.liveTurns[discussionId] ?? {}), [event.data.turn.id]: event.data.turn },
      },
    };
  }
  if (event.type === "turn_delta") {
    const current = workspace.liveTurns[discussionId]?.[event.data.turnId];
    if (!current) return workspace;
    return {
      ...workspace,
      liveTurns: {
        ...workspace.liveTurns,
        [discussionId]: {
          ...workspace.liveTurns[discussionId],
          [event.data.turnId]: { ...current, content: `${current.content ?? ""}${event.data.delta ?? ""}` },
        },
      },
    };
  }
  if (event.type === "turn_completed") {
    const nextLiveTurns = { ...(workspace.liveTurns[discussionId] ?? {}) };
    delete nextLiveTurns[event.data.turn.id];
    return updateExchange({
      ...workspace,
      liveTurns: { ...workspace.liveTurns, [discussionId]: nextLiveTurns },
    }, discussionId, (current) => ({ ...current, turns: upsertTurns(current.turns, [event.data.turn]) }));
  }
  if (event.type === "brief_started") {
    return { ...workspace, liveBriefs: { ...workspace.liveBriefs, [discussionId]: event.data.brief } };
  }
  if (event.type === "brief_retrying") {
    return {
      ...workspace,
      liveBriefs: {
        ...workspace.liveBriefs,
        [discussionId]: {
          discussionId,
          mode: exchange.discussion.mode,
          content: "",
          status: "retrying",
          attempt: event.data.attempt,
          maxAttempts: event.data.maxAttempts,
        },
      },
    };
  }
  if (event.type === "brief_delta") {
    const current = workspace.liveBriefs[discussionId] ?? { content: "", status: "streaming" };
    return {
      ...workspace,
      liveBriefs: {
        ...workspace.liveBriefs,
        [discussionId]: { ...current, content: `${current.content ?? ""}${event.data.delta ?? ""}` },
      },
    };
  }
  if (event.type === "brief_completed") {
    return updateExchange({
      ...workspace,
      liveBriefs: omitKey(workspace.liveBriefs, discussionId),
    }, discussionId, (current) => ({ ...current, brief: event.data.brief }));
  }
  if (["context_usage_updated", "context_compaction_started", "context_compaction_completed"].includes(event.type)) {
    if (!event.data.contextUsage || !workspace.conversation?.conversation) return workspace;
    return {
      ...workspace,
      conversation: {
        ...workspace.conversation,
        conversation: {
          ...workspace.conversation.conversation,
          contextUsage: event.data.contextUsage,
        },
      },
    };
  }
  if (event.type === "context_compaction_failed" && workspace.conversation?.conversation) {
    const currentUsage = workspace.conversation.conversation.contextUsage ?? {};
    return {
      ...workspace,
      conversation: {
        ...workspace.conversation,
        conversation: {
          ...workspace.conversation.conversation,
          contextUsage: { ...currentUsage, status: "warning", warning: event.data.error },
        },
      },
    };
  }
  const terminalStatus = {
    discussion_completed: "completed",
    discussion_cancelled: "cancelled",
    discussion_failed: "failed",
  }[event.type];
  if (terminalStatus) {
    return updateExchange({
      ...workspace,
      liveTurns: omitKey(workspace.liveTurns, discussionId),
      liveBriefs: omitKey(workspace.liveBriefs, discussionId),
      isSubmitting: false,
    }, discussionId, (current) => ({
      ...current,
      discussion: { ...current.discussion, ...event.data, status: terminalStatus },
    }));
  }
  return workspace;
}

export function mergeHistoryPage(history, page, append = false) {
  const source = append ? [...history.items, ...(page.items ?? [])] : page.items ?? [];
  const seen = new Set();
  const items = source.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });

  return {
    error: "",
    hasLoaded: true,
    isLoading: false,
    items,
    nextCursor: page.nextCursor ?? null,
  };
}

export function chatReducer(state, action) {
  switch (action.type) {
    case "mode/set":
      return { ...state, mode: action.mode, drawerOpen: false };
    case "drawer/set":
      return { ...state, drawerOpen: Boolean(action.open) };
    case "workspace/patch":
      return {
        ...state,
        workspaces: {
          ...state.workspaces,
          [action.mode]: { ...state.workspaces[action.mode], ...action.patch },
        },
      };
    case "workspace/snapshot":
      if (action.expectedId && state.workspaces[action.mode].conversationId !== action.expectedId) {
        return state;
      }
      {
        const workspace = applyConversationSnapshot(state.workspaces[action.mode], action.snapshot);
        const toolAccess = action.toolAccess ? { ...workspace.toolAccess, ...action.toolAccess } : workspace.toolAccess;
        const nextWorkspace = { ...workspace, toolAccess };
        return {
          ...state,
          workspaces: {
            ...state.workspaces,
            [action.mode]: nextWorkspace,
          },
          histories: {
            ...state.histories,
            [action.mode]: reconcileHistoryWithWorkspace(state.histories[action.mode], nextWorkspace),
          },
        };
      }
    case "workspace/optimistic-start":
      return {
        ...state,
        workspaces: {
          ...state.workspaces,
          [action.mode]: startOptimisticExchange(state.workspaces[action.mode], action.discussion),
        },
      };
    case "workspace/optimistic-fail":
      return {
        ...state,
        workspaces: {
          ...state.workspaces,
          [action.mode]: failOptimisticExchange(
            state.workspaces[action.mode],
            action.discussionId,
            action.failure,
          ),
        },
      };
    case "workspace/discussion-stop": {
      const currentWorkspace = state.workspaces[action.mode];
      const conversationId = currentWorkspace.conversationId;
      const nextWorkspace = stopDiscussion(currentWorkspace, action.discussionId);
      const latestStatus = nextWorkspace.conversation?.exchanges?.at(-1)?.discussion.status ?? null;
      return {
        ...state,
        workspaces: {
          ...state.workspaces,
          [action.mode]: nextWorkspace,
        },
        histories: {
          ...state.histories,
          [action.mode]: {
            ...state.histories[action.mode],
            items: state.histories[action.mode].items
              .map((item) => item.id === conversationId ? { ...item, latestStatus } : item),
          },
        },
      };
    }
    case "workspace/event": {
      const workspace = applyStreamEvent(state.workspaces[action.mode], action.discussionId, action.event);
      return {
        ...state,
        workspaces: {
          ...state.workspaces,
          [action.mode]: workspace,
        },
        histories: {
          ...state.histories,
          [action.mode]: reconcileHistoryWithWorkspace(state.histories[action.mode], workspace),
        },
      };
    }
    case "workspace/reset":
      if (action.expectedId && state.workspaces[action.mode].conversationId !== action.expectedId) {
        return state;
      }
      return {
        ...state,
        workspaces: {
          ...state.workspaces,
          [action.mode]: resetWorkspace(state.workspaces[action.mode]),
        },
      };
    case "history/loading":
      return {
        ...state,
        histories: {
          ...state.histories,
          [action.mode]: { ...state.histories[action.mode], error: "", isLoading: true },
        },
      };
    case "history/page":
      return {
        ...state,
        histories: {
          ...state.histories,
          [action.mode]: reconcileHistoryWithWorkspace(
            mergeHistoryPage(state.histories[action.mode], action.page, action.append),
            state.workspaces[action.mode],
          ),
        },
      };
    case "history/error":
      return {
        ...state,
        histories: {
          ...state.histories,
          [action.mode]: { ...state.histories[action.mode], error: action.error, isLoading: false },
        },
      };
    case "history/remove":
      return {
        ...state,
        histories: {
          ...state.histories,
          [action.mode]: {
            ...state.histories[action.mode],
            items: state.histories[action.mode].items.filter((item) => item.id !== action.id),
          },
        },
      };
    case "reset":
      return createChatState();
    default:
      return state;
  }
}

function updateExchange(workspace, discussionId, updater) {
  if (!workspace.conversation) return workspace;
  return {
    ...workspace,
    conversation: {
      ...workspace.conversation,
      exchanges: workspace.conversation.exchanges.map((exchange) =>
        exchange.discussion.id === discussionId ? updater(exchange) : exchange),
    },
  };
}

function reconcileHistoryWithWorkspace(history, workspace) {
  const conversationId = workspace.conversation?.conversation?.id ?? workspace.conversationId;
  const latestStatus = workspace.conversation?.exchanges?.at(-1)?.discussion?.status;
  if (!conversationId || !latestStatus) return history;
  return {
    ...history,
    items: history.items.map((item) => item.id === conversationId ? { ...item, latestStatus } : item),
  };
}

function mergeSources(current = [], incoming = []) {
  const sources = new Map(current.map((source) => [source.url, source]));
  for (const source of incoming ?? []) {
    if (source?.url) sources.set(source.url, source);
  }
  return [...sources.values()];
}

function upsertTurns(currentTurns = [], incomingTurns = []) {
  const rows = new Map(currentTurns.map((turn) => [turn.id, turn]));
  incomingTurns.forEach((turn) => rows.set(turn.id, turn));
  return [...rows.values()].sort((left, right) => left.round - right.round || left.createdAt?.localeCompare(right.createdAt ?? "") || 0);
}

function omitKey(object, key) {
  const next = { ...object };
  delete next[key];
  return next;
}

function emptyBriefPayload(outcome) {
  return {
    outcome,
    agreements: [],
    disagreements: [],
    tradeOffs: [],
    assumptions: [],
    unresolvedQuestions: [],
    opinionChanges: [],
    invalidItems: [],
  };
}
