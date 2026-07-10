import { DEFAULT_MODELS } from "../../../../shared/contracts.js";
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
    rounds: workspace?.rounds ?? 2,
    selectedModels: [...(workspace?.selectedModels ?? DEFAULT_MODELS)],
    collapseState: workspace?.collapseState ?? createCollapseState(),
    toolAccess: workspace?.toolAccess ?? createToolAccessState(),
  };
}

export function applyConversationSnapshot(workspace, snapshot) {
  const latestDiscussion = snapshot?.exchanges?.at(-1)?.discussion;
  return {
    ...workspace,
    context: snapshot?.conversation?.baseContext ?? "",
    conversation: snapshot,
    conversationId: snapshot?.conversation?.id ?? workspace.conversationId,
    error: "",
    errorCode: "",
    isLoading: false,
    isSubmitting: false,
    rounds: latestDiscussion?.rounds ?? workspace.rounds,
    selectedModels: latestDiscussion?.models ?? workspace.selectedModels,
    toolAccess: {
      ...createToolAccessState(),
      ...(latestDiscussion?.tools ?? workspace.toolAccess),
    },
  };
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
      return {
        ...state,
        workspaces: {
          ...state.workspaces,
          [action.mode]: applyConversationSnapshot(state.workspaces[action.mode], action.snapshot),
        },
      };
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
          [action.mode]: mergeHistoryPage(state.histories[action.mode], action.page, action.append),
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
