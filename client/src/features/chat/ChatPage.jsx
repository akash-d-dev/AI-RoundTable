import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { estimateMeshCalls, filterSupportedParticipantModels } from "../../../../shared/contracts.js";
import {
  ApiError,
  apiUrl,
  cancelDiscussion,
  compactConversation as requestContextCompaction,
  createExchange,
  deleteConversation,
  getAccess,
  getConversation,
  getCurrentUser,
  getModels,
  getUserContext,
  listConversations,
  logout,
  openDiscussionEvents,
  renameConversation,
  retryDiscussionTurn,
  saveUserContext,
  startConversation,
} from "../../lib/api.js";
import {
  CLOSE_GRACE_MS,
  classifyPopupClose,
  isAuthMessage,
  LOGIN_TIMEOUT_MS,
  popupFeatures,
  SESSION_POLL_INTERVAL_MS,
  subscribeToAuthChannel,
  subscribeToAuthStorage,
  waitForAuthenticatedAccess,
  waitForAuthenticatedUser,
} from "./auth-popup.js";
import { authLog } from "../../lib/auth-debug.js";
import { CHAT_MODES, chatReducer, createChatState } from "./chat-state.js";
import { buildChatPath, parseChatRoute } from "./chat-route.js";
import { areAllRoundsCollapsed, collectRoundKeys, normalizeCollapseState, toggleAllRoundsState, toggleRoundState } from "./collapse-state.js";
import { Composer } from "./Composer.jsx";
import {
  getConversationInternetPreference,
  removeConversationInternetPreference,
  saveConversationInternetPreference,
} from "./conversation-tool-preferences.js";
import { ConversationSidebar } from "./ConversationSidebar.jsx";
import { createToolAccessState, INTERNET_ACCESS, toggleToolAccess } from "./tool-access-state.js";
import { ScrollToBottomButton } from "./ScrollToBottomButton.jsx";
import { Thread } from "./Thread.jsx";
import { TopSettingsBar } from "./TopSettingsBar.jsx";
import { useTheme } from "../theme/useTheme.js";

const LEGACY_CHAT_STORAGE_KEYS = ["ai-council:conversation-ids:v1", "ai-council:thread-collapse:v1"];
const TERMINAL_EVENTS = new Set(["discussion_completed", "discussion_failed", "discussion_cancelled"]);
const CONTEXT_SAVE_DELAY_MS = 500;

function createContextSaveState() {
  return Object.fromEntries(CHAT_MODES.map((mode) => [mode, false]));
}

export function ChatPage() {
  const { theme, toggleTheme } = useTheme();
  const initialRouteRef = useRef(parseChatRoute(window.location.pathname));
  const pendingRouteConversationRef = useRef(initialRouteRef.current.conversationId);
  const [chat, dispatch] = useReducer(chatReducer, undefined, () => ({
    ...createChatState(),
    mode: initialRouteRef.current.mode,
  }));
  const [models, setModels] = useState([]);
  const [summarizer, setSummarizer] = useState(null);
  const [executionMode, setExecutionMode] = useState("standard");
  const [auth, setAuth] = useState({ user: null, status: "loading", error: "" });
  const [access, setAccess] = useState(createLoadingAccess);
  const [contextSaveState, setContextSaveState] = useState(createContextSaveState);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [isCompactingContext, setIsCompactingContext] = useState(false);
  const [retryingTurnIds, setRetryingTurnIds] = useState(() => new Set());
  const chatMainRef = useRef(null);
  const loginCleanupRef = useRef(null);
  const pendingLoginIntentRef = useRef(null);
  const contextSaveTimersRef = useRef(createContextSaveState());
  const contextSaveRequestRef = useRef(Object.fromEntries(CHAT_MODES.map((targetMode) => [targetMode, 0])));
  const historyRequestRef = useRef({ regular: 0, auditable: 0 });
  const selectionRequestRef = useRef({ regular: 0, auditable: 0 });
  const submitRequestRef = useRef({ regular: 0, auditable: 0 });
  const refreshRequestRef = useRef({ regular: 0, auditable: 0 });
  const enterGuestRef = useRef(null);

  const { mode } = chat;
  const workspace = chat.workspaces[mode];
  const history = chat.histories[mode];
  const {
    collapseState,
    context,
    conversation,
    conversationId,
    error,
    errorCode,
    input,
    isLoading,
    isSubmitting,
    rounds,
    selectedModels,
    toolAccess,
  } = workspace;
  const supportedSelectedModels = filterSupportedParticipantModels(selectedModels);
  const activeDiscussion = [...(conversation?.exchanges ?? [])]
    .reverse()
    .find((exchange) => ["queued", "running"].includes(exchange.discussion.status))?.discussion;
  const isRetryingCurrentConversation = (conversation?.exchanges ?? []).some((exchange) =>
    exchange.turns.some((turn) => retryingTurnIds.has(turn.id)),
  );
  const isLocked = isSubmitting || isLoading || isCompactingContext || Boolean(activeDiscussion) || isRetryingCurrentConversation;
  const canCancel = Boolean(activeDiscussion);
  const requiredHits = estimateMeshCalls(supportedSelectedModels.length, rounds);
  const isGuest = access.status !== "loading" && !access.authenticated;
  const isAuditableAllowed = access.allowedModes.includes("auditable");
  const internetAllowed = Boolean(access.tools.internet);
  const quotaBlocked = Boolean(isGuest && access.quota && requiredHits > access.quota.remaining);

  const selectedCountWarning = useMemo(() => {
    if (supportedSelectedModels.length < 2) return "Choose at least 2 models.";
    if (supportedSelectedModels.length > 5) return "Choose 5 models max.";
    return "";
  }, [supportedSelectedModels.length]);

  const roundKeys = useMemo(() => collectRoundKeys(conversation), [conversation]);
  const areRoundsCollapsed = areAllRoundsCollapsed(collapseState, roundKeys);

  const cancelContextSaves = useCallback(({ resetState = true } = {}) => {
    for (const targetMode of CHAT_MODES) {
      if (contextSaveTimersRef.current[targetMode]) {
        window.clearTimeout(contextSaveTimersRef.current[targetMode]);
        contextSaveTimersRef.current[targetMode] = null;
      }
      contextSaveRequestRef.current[targetMode] += 1;
    }
    if (resetState) setContextSaveState(createContextSaveState());
  }, []);

  const loadUserContextPrefs = useCallback(async () => {
    const contexts = await getUserContext();
    dispatch({ type: "workspace/patch", mode: "regular", patch: { context: contexts.regular ?? "" } });
    dispatch({ type: "workspace/patch", mode: "auditable", patch: { context: contexts.auditable ?? "" } });
    return contexts;
  }, []);

  const loadHistoryPage = useCallback(async (targetMode, { append = false, cursor = null } = {}) => {
    const requestId = ++historyRequestRef.current[targetMode];
    dispatch({ type: "history/loading", mode: targetMode });
    try {
      const page = await listConversations({ mode: targetMode, cursor, limit: 20 });
      if (requestId !== historyRequestRef.current[targetMode]) return;
      dispatch({ type: "history/page", mode: targetMode, page, append });
    } catch (err) {
      if (requestId !== historyRequestRef.current[targetMode]) return;
      if (err.status === 401 && enterGuestRef.current) {
        await enterGuestRef.current("Your session expired. Log in to continue.");
        return;
      }
      dispatch({ type: "history/error", mode: targetMode, error: err.message });
    }
  }, []);

  const enterGuestMode = useCallback(async (message = "") => {
    cancelContextSaves();
    historyRequestRef.current.regular += 1;
    historyRequestRef.current.auditable += 1;
    selectionRequestRef.current.regular += 1;
    selectionRequestRef.current.auditable += 1;
    submitRequestRef.current.regular += 1;
    submitRequestRef.current.auditable += 1;
    refreshRequestRef.current.regular += 1;
    refreshRequestRef.current.auditable += 1;
    dispatch({ type: "reset" });
    setAuth({ user: null, status: "anonymous", error: message });
    try {
      setAccess(normalizeAccess(await getAccess()));
    } catch (err) {
      setAccess(createGuestAccess(err.message));
    }
  }, [cancelContextSaves]);
  enterGuestRef.current = enterGuestMode;

  const refreshConversation = useCallback(async (targetMode, id) => {
    if (!id) return;
    const requestId = ++refreshRequestRef.current[targetMode];
    try {
      const snapshot = await getConversation(id);
      if (requestId !== refreshRequestRef.current[targetMode]) return;
      applyConversationSnapshot(targetMode, snapshot, id);
    } catch (err) {
      if (requestId !== refreshRequestRef.current[targetMode]) return;
      if (err.status === 404) {
        dispatch({ type: "history/remove", mode: targetMode, id });
        dispatch({ type: "workspace/reset", mode: targetMode, expectedId: id });
        return;
      }
      if (err.status === 401 && auth.user) {
        await enterGuestMode("Your session expired. Log in to continue.");
        return;
      }
      dispatch({ type: "workspace/patch", mode: targetMode, patch: { error: err.message, errorCode: err.code ?? "" } });
    }
  }, [auth.user, enterGuestMode]);

  function applyConversationSnapshot(targetMode, snapshot, expectedId) {
    const id = snapshot?.conversation?.id;
    const internetPreference = getConversationInternetPreference(id);
    dispatch({
      type: "workspace/snapshot",
      mode: targetMode,
      snapshot,
      expectedId,
      toolAccess: internetPreference === null ? undefined : { [INTERNET_ACCESS]: internetPreference },
    });
  }

  useEffect(() => {
    let isCurrent = true;
    clearLegacyChatStorage();

    async function bootstrap() {
      const modelsRequest = getModels().then(
        (value) => ({ status: "fulfilled", value }),
        (reason) => ({ status: "rejected", reason }),
      );
      let identity = await fetchIdentityPair();
      if (identity.isMismatched) identity = await fetchIdentityPair();
      authLog("bootstrap:identity", {
        hasUser: Boolean(identity.user),
        accessAuthenticated: Boolean(identity.access?.authenticated),
        isMismatched: identity.isMismatched,
        error: identity.error || identity.accessError || null,
      });
      const modelsResult = await modelsRequest;
      if (!isCurrent) return;

      if (modelsResult.status === "fulfilled") {
        setModels(modelsResult.value.models);
        setSummarizer(modelsResult.value.summarizer ?? null);
        setExecutionMode(modelsResult.value.executionMode ?? "standard");
      } else {
        dispatch({ type: "workspace/patch", mode: "regular", patch: { error: modelsResult.reason.message } });
      }

      if (!identity.isMismatched && identity.access) {
        const normalized = normalizeAccess(identity.access);
        setAccess(normalized);
        if (identity.user && normalized.authenticated) {
          setAuth({ user: identity.user, status: "authenticated", error: "" });
          try {
            await loadUserContextPrefs();
          } catch (err) {
            if (!isCurrent) return;
            if (err.status === 401) {
              await enterGuestMode("Your session expired. Log in to continue.");
              return;
            }
            setAuth((current) => ({ ...current, error: err.message }));
          }
          await loadHistoryPage(initialRouteRef.current.mode);
          return;
        }
        setAuth({ user: null, status: "anonymous", error: "" });
        return;
      }

      setAuth({
        user: null,
        status: "anonymous",
        error: identity.isMismatched ? "Authentication status could not be confirmed." : identity.error,
      });
      setAccess(createGuestAccess(identity.accessError));
    }

    bootstrap();
    return () => {
      isCurrent = false;
    };
  }, [enterGuestMode, loadHistoryPage, loadUserContextPrefs]);

  useEffect(() => () => loginCleanupRef.current?.(), []);
  useEffect(() => () => cancelContextSaves({ resetState: false }), [cancelContextSaves]);

  useEffect(() => {
    if (access.status === "loading") return;
    if (mode !== "auditable" || isAuditableAllowed) return;
    pendingRouteConversationRef.current = null;
    dispatch({ type: "mode/set", mode: "regular" });
  }, [access.status, isAuditableAllowed, mode]);

  useEffect(() => {
    if (auth.status !== "authenticated" || !pendingRouteConversationRef.current) return;
    const id = pendingRouteConversationRef.current;
    pendingRouteConversationRef.current = null;
    selectConversation(id, { force: true });
  }, [auth.status]);

  useEffect(() => {
    if (pendingRouteConversationRef.current) return;
    const nextPath = buildChatPath(mode, conversationId);
    if (window.location.pathname !== nextPath) window.history.pushState(null, "", nextPath);
  }, [conversationId, mode]);

  useEffect(() => {
    function handlePopState() {
      const route = parseChatRoute(window.location.pathname);
      pendingRouteConversationRef.current = null;
      dispatch({ type: "mode/set", mode: route.mode });
      if (route.conversationId) {
        selectConversation(route.conversationId, { mode: route.mode, force: true });
      } else {
        resetChat(route.mode);
      }
      if (auth.user && !chat.histories[route.mode].hasLoaded) loadHistoryPage(route.mode);
    }

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [auth.user, chat.histories, loadHistoryPage]);

  useEffect(() => {
    if (!activeDiscussion || !conversationId) return undefined;
    const targetMode = mode;
    const id = conversationId;
    refreshConversation(targetMode, id);
    const close = openDiscussionEvents(activeDiscussion.id, {
      onEvent: (event) => {
        dispatch({ type: "workspace/event", mode: targetMode, discussionId: activeDiscussion.id, event });
        if (auth.user && TERMINAL_EVENTS.has(event.type)) loadHistoryPage(targetMode);
      },
      onError: () => dispatch({
        type: "workspace/patch",
        mode: targetMode,
        patch: { error: "Live stream interrupted. Polling will keep refreshing.", errorCode: "" },
      }),
    });
    const fallback = setInterval(() => refreshConversation(targetMode, id), 5000);
    return () => {
      close();
      clearInterval(fallback);
    };
  }, [activeDiscussion?.id, auth.user, conversationId, loadHistoryPage, mode, refreshConversation]);

  async function acceptAuthenticatedUser(knownUser = null) {
    const intent = pendingLoginIntentRef.current;
    pendingLoginIntentRef.current = null;
    authLog("accept:start", { hasKnownUser: Boolean(knownUser) });
    const [resolvedUser, nextAccess] = await Promise.all([
      knownUser ?? waitForAuthenticatedUser(getCurrentUser),
      waitForAuthenticatedAccess(getAccess),
    ]);
    const authenticatedUser = knownUser ?? resolvedUser;
    authLog("accept:resolved", {
      hasUser: Boolean(authenticatedUser),
      accessAuthenticated: Boolean(nextAccess?.authenticated),
    });
    if (!authenticatedUser || !nextAccess?.authenticated) {
      throw new Error("Google sign-in did not create a session. Please try again.");
    }

    historyRequestRef.current.regular += 1;
    historyRequestRef.current.auditable += 1;
    selectionRequestRef.current.regular += 1;
    selectionRequestRef.current.auditable += 1;
    submitRequestRef.current.regular += 1;
    submitRequestRef.current.auditable += 1;
    refreshRequestRef.current.regular += 1;
    refreshRequestRef.current.auditable += 1;
    dispatch({ type: "reset" });
    setAccess(normalizeAccess(nextAccess));
    setAuth({ user: authenticatedUser, status: "authenticated", error: "" });

    const targetMode = intent?.type === "auditable" ? "auditable" : intent?.mode ?? "regular";
    dispatch({ type: "mode/set", mode: targetMode });
    if (intent?.type === "internet") {
      dispatch({ type: "workspace/patch", mode: targetMode, patch: { toolAccess: { internet: true } } });
    }
    try {
      await loadUserContextPrefs();
    } catch (err) {
      if (err.status === 401) {
        await enterGuestMode("Your session expired. Log in to continue.");
        return;
      }
      setAuth((current) => ({ ...current, error: err.message }));
    }
    await loadHistoryPage(targetMode);
  }

  function startLogin(intent = null) {
    loginCleanupRef.current?.();
    pendingLoginIntentRef.current = intent;
    authLog("login:start", { intent: intent?.type ?? null });
    let popup = null;
    let pollTimer = null;
    let closeAuthChannel = null;
    let closeAuthStorage = null;
    let isSettled = false;
    let isPolling = false;
    const openedAt = Date.now();
    let popupClosedAt = null;
    const cleanup = () => {
      window.removeEventListener("message", handleMessage);
      closeAuthChannel?.();
      closeAuthChannel = null;
      closeAuthStorage?.();
      closeAuthStorage = null;
      if (pollTimer) window.clearInterval(pollTimer);
      pollTimer = null;
      if (loginCleanupRef.current === cleanup) loginCleanupRef.current = null;
    };
    const stop = (reason, errorMessage = "") => {
      if (isSettled) return;
      isSettled = true;
      authLog("login:stopped", { reason, errorMessage });
      pendingLoginIntentRef.current = null;
      cleanup();
      setIsAuthenticating(false);
      if (errorMessage) setAuth((current) => ({ ...current, error: errorMessage }));
    };
    const finish = async (knownUser, source) => {
      if (isSettled) return;
      isSettled = true;
      authLog("login:session-detected", { source, email: knownUser?.email ?? null });
      cleanup();
      try {
        await acceptAuthenticatedUser(knownUser);
        authLog("login:completed", { source });
      } catch (err) {
        authLog("login:accept-failed", { source, error: err.message });
        pendingLoginIntentRef.current = null;
        setAuth((current) => ({ ...current, error: err.message }));
      } finally {
        setIsAuthenticating(false);
      }
    };
    const handleAuthResult = (data, source) => {
      authLog("login:signal", { source, ok: data?.ok === true, message: data?.message ?? null });
      if (data?.ok === true) {
        finish(data.user ?? null, source);
        return;
      }
      stop("popup-reported-failure", data?.message ?? "Google sign-in could not be completed.");
    };
    const handleMessage = (event) => {
      if (!isAuthMessage(event, popup)) return;
      handleAuthResult(event.data, "postMessage");
    };
    const handleChannelMessage = (event) => {
      if (event.data?.type !== "ai-council:auth") return;
      handleAuthResult(event.data, "broadcast");
    };

    window.addEventListener("message", handleMessage);
    closeAuthChannel = subscribeToAuthChannel(handleChannelMessage);
    closeAuthStorage = subscribeToAuthStorage(handleChannelMessage);
    popup = window.open(apiUrl("/api/auth/google"), "ai-council-google-login", popupFeatures());
    if (!popup) {
      authLog("login:popup-blocked");
      stop("popup-blocked", "Your browser blocked the login popup. Please allow popups and try again.");
      return;
    }
    authLog("login:popup-opened");

    setIsAuthenticating(true);
    setAuth((current) => ({ ...current, error: "" }));

    // The popup's success signals are unreliable: Google's pages carry COOP
    // headers that can sever `window.opener` (making `popup.closed` lie and
    // postMessage a no-op), and the callback page lives on the API origin, so
    // BroadcastChannel/storage events cannot cross to this app origin. The
    // session poll below is the source of truth; signals only speed it up.
    pollTimer = window.setInterval(async () => {
      if (isSettled || isPolling) return;
      const now = Date.now();

      if (popup.closed && popupClosedAt === null) {
        popupClosedAt = now;
        const closeKind = classifyPopupClose({ openedAt, closedAt: now });
        authLog("login:popup-close-signal", { afterMs: now - openedAt, closeKind });
      }

      if (now - openedAt > LOGIN_TIMEOUT_MS) {
        stop("timeout", "Google sign-in timed out. Please try again.");
        return;
      }
      const userClosed = popupClosedAt !== null
        && classifyPopupClose({ openedAt, closedAt: popupClosedAt }) === "user-closed";
      if (userClosed && now - popupClosedAt > CLOSE_GRACE_MS) {
        stop("popup-closed-without-session");
        return;
      }

      isPolling = true;
      try {
        const { user } = await getCurrentUser();
        if (user) await finish(user, "session-poll");
      } catch (err) {
        authLog("login:poll-error", { error: err.message });
      } finally {
        isPolling = false;
      }
    }, SESSION_POLL_INTERVAL_MS);
    loginCleanupRef.current = cleanup;
  }

  async function signOut() {
    try {
      await logout();
      await enterGuestMode();
    } catch (err) {
      setAuth((current) => ({ ...current, error: err.message }));
    }
  }

  function changeMode(nextMode) {
    if (nextMode === mode) return;
    if (nextMode === "auditable" && !isAuditableAllowed) {
      startLogin({ type: "auditable", mode: "auditable" });
      return;
    }
    dispatch({ type: "mode/set", mode: nextMode });
    if (auth.user && !chat.histories[nextMode].hasLoaded) loadHistoryPage(nextMode);
  }

  function toggleModel(id) {
    if (isLocked) return;
    const nextModels = supportedSelectedModels.includes(id)
      ? supportedSelectedModels.filter((model) => model !== id)
      : supportedSelectedModels.length >= 5
        ? supportedSelectedModels
        : [...supportedSelectedModels, id];
    patchWorkspace(mode, { selectedModels: nextModels, error: "", errorCode: "" });
  }

  function toggleInternet() {
    if (!internetAllowed) {
      startLogin({ type: "internet", mode });
      return;
    }
    const nextToolAccess = toggleToolAccess(toolAccess, INTERNET_ACCESS);
    patchWorkspace(mode, {
      toolAccess: nextToolAccess,
      error: "",
      errorCode: "",
    });
    if (conversationId) saveConversationInternetPreference(conversationId, nextToolAccess.internet);
  }

  function scheduleContextSave(targetMode, nextContext) {
    const requestId = ++contextSaveRequestRef.current[targetMode];
    if (contextSaveTimersRef.current[targetMode]) {
      window.clearTimeout(contextSaveTimersRef.current[targetMode]);
    }
    contextSaveTimersRef.current[targetMode] = window.setTimeout(async () => {
      if (requestId !== contextSaveRequestRef.current[targetMode]) return;
      contextSaveTimersRef.current[targetMode] = null;
      setContextSaveState((current) => ({ ...current, [targetMode]: true }));
      try {
        await saveUserContext({ mode: targetMode, context: nextContext });
      } catch (err) {
        if (requestId !== contextSaveRequestRef.current[targetMode]) return;
        if (err.status === 401) {
          await enterGuestMode("Your session expired. Log in to continue.");
          return;
        }
        setAuth((current) => ({ ...current, error: err.message }));
      } finally {
        if (requestId === contextSaveRequestRef.current[targetMode]) {
          setContextSaveState((current) => ({ ...current, [targetMode]: false }));
        }
      }
    }, CONTEXT_SAVE_DELAY_MS);
  }

  function changeContext(nextContext) {
    const targetMode = mode;
    patchWorkspace(targetMode, { context: nextContext });
    if (auth.user) scheduleContextSave(targetMode, nextContext);
  }

  async function submit(event) {
    event.preventDefault();
    const question = input.trim();
    if (!question || isLocked || selectedCountWarning || access.status === "loading") return;
    if (mode === "auditable" && !isAuditableAllowed) {
      startLogin({ type: "auditable", mode: "auditable" });
      return;
    }
    if (quotaBlocked) {
      patchWorkspace(mode, {
        error: `This run needs ${requiredHits} Mesh hits, but only ${access.quota.remaining} remain. Log in to continue.`,
        errorCode: "GUEST_MESH_QUOTA_EXCEEDED",
      });
      return;
    }

    const targetMode = mode;
    const requestId = ++submitRequestRef.current[targetMode];
    const payload = {
      question,
      context,
      models: supportedSelectedModels,
      rounds,
      tools: { internet: Boolean(internetAllowed && toolAccess.internet) },
    };
    const optimisticDiscussionId = `optimistic:${targetMode}:${requestId}:${Date.now()}`;
    dispatch({
      type: "workspace/optimistic-start",
      mode: targetMode,
      discussion: {
        id: optimisticDiscussionId,
        question,
        context,
        mode: targetMode,
        models: supportedSelectedModels,
        rounds,
        tools: payload.tools,
        status: "submitting",
        completionReason: null,
        endedAtRound: null,
        error: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    });

    try {
      const result = conversationId
        ? await createExchange(conversationId, payload)
        : await startConversation({ ...payload, mode: targetMode });
      if (result.quota) setAccess((current) => ({ ...current, quota: result.quota }));
      if (auth.user) loadHistoryPage(targetMode);
      if (requestId !== submitRequestRef.current[targetMode]) return;
      const savedConversationId = result.conversation?.conversation?.id;
      if (!conversationId && savedConversationId) {
        saveConversationInternetPreference(savedConversationId, toolAccess.internet);
      }
      applyConversationSnapshot(targetMode, result.conversation);
    } catch (err) {
      if (requestId !== submitRequestRef.current[targetMode]) return;
      if (err.status === 401 && auth.user) {
        await enterGuestMode("Your session expired. Log in to continue.");
        dispatch({
          type: "workspace/optimistic-fail",
          mode: targetMode,
          discussionId: optimisticDiscussionId,
          failure: { error: "Your session expired. Log in to continue.", errorCode: err.code ?? "", input: question },
        });
        return;
      }
      if (err.code === "GUEST_MESH_QUOTA_EXCEEDED") {
        setAccess((current) => ({ ...current, quota: quotaFromError(err, current.quota) }));
      }
      dispatch({
        type: "workspace/optimistic-fail",
        mode: targetMode,
        discussionId: optimisticDiscussionId,
        failure: {
          error: runErrorMessage(err),
          errorCode: err.code ?? "",
          input: question,
        },
      });
    }
  }

  async function cancel() {
    if (!activeDiscussion) return;
    const targetMode = mode;
    const discussionId = activeDiscussion.id;
    refreshRequestRef.current[targetMode] += 1;
    historyRequestRef.current[targetMode] += 1;
    dispatch({ type: "workspace/discussion-stop", mode: targetMode, discussionId });
    try {
      await cancelDiscussion(discussionId);
      await refreshConversation(targetMode, conversationId);
      if (auth.user) loadHistoryPage(targetMode);
    } catch (err) {
      if (err.status === 404) return;
      patchWorkspace(targetMode, { error: err.message, errorCode: err.code ?? "" });
    }
  }

  async function retryFailedTurn(turn) {
    const exchange = conversation?.exchanges?.find((row) => row.turns.some((candidate) => candidate.id === turn.id));
    if (!exchange || retryingTurnIds.has(turn.id)) return;
    const targetMode = mode;
    const expectedConversationId = conversationId;
    setRetryingTurnIds((current) => new Set(current).add(turn.id));
    patchWorkspace(targetMode, { error: "", errorCode: "" });
    try {
      const result = await retryDiscussionTurn(exchange.discussion.id, turn.id);
      if (result.quota) setAccess((current) => ({ ...current, quota: result.quota }));
      applyConversationSnapshot(targetMode, result.conversation, expectedConversationId);
      if (auth.user) loadHistoryPage(targetMode);
    } catch (err) {
      if (err.code === "GUEST_MESH_QUOTA_EXCEEDED") {
        setAccess((current) => ({ ...current, quota: quotaFromError(err, current.quota) }));
      }
      patchWorkspace(targetMode, { error: runErrorMessage(err), errorCode: err.code ?? "" });
    } finally {
      setRetryingTurnIds((current) => {
        const next = new Set(current);
        next.delete(turn.id);
        return next;
      });
    }
  }

  function newChat() {
    resetChat(mode);
    dispatch({ type: "drawer/set", open: false });
  }

  function resetChat(targetMode) {
    selectionRequestRef.current[targetMode] += 1;
    submitRequestRef.current[targetMode] += 1;
    refreshRequestRef.current[targetMode] += 1;
    dispatch({ type: "workspace/reset", mode: targetMode });
    dispatch({ type: "workspace/patch", mode: targetMode, patch: { toolAccess: createToolAccessState() } });
  }

  async function selectConversation(id, { mode: requestedMode = mode, force = false } = {}) {
    const currentConversationId = chat.workspaces[requestedMode].conversationId;
    if (!force && id === currentConversationId) {
      dispatch({ type: "drawer/set", open: false });
      return;
    }
    const targetMode = requestedMode;
    const requestId = ++selectionRequestRef.current[targetMode];
    patchWorkspace(targetMode, {
      conversation: null,
      conversationId: id,
      error: "",
      errorCode: "",
      input: "",
      isLoading: true,
    });
    dispatch({ type: "drawer/set", open: false });
    try {
      const snapshot = await getConversation(id);
      if (requestId !== selectionRequestRef.current[targetMode]) return;
      applyConversationSnapshot(targetMode, snapshot, id);
    } catch (err) {
      if (requestId !== selectionRequestRef.current[targetMode]) return;
      if (err.status === 404) {
        dispatch({ type: "history/remove", mode: targetMode, id });
        dispatch({ type: "workspace/reset", mode: targetMode });
        return;
      }
      if (err.status === 401) {
        await enterGuestMode("Your session expired. Log in to continue.");
        return;
      }
      patchWorkspace(targetMode, { error: err.message, errorCode: err.code ?? "", isLoading: false });
    }
  }

  async function removeConversation(id) {
    try {
      await deleteConversation(id);
      removeConversationInternetPreference(id);
      refreshRequestRef.current[mode] += 1;
      dispatch({ type: "history/remove", mode, id });
      if (conversationId === id) dispatch({ type: "workspace/reset", mode });
      await loadHistoryPage(mode);
    } catch (err) {
      if (err.status === 401) {
        await enterGuestMode("Your session expired. Log in to continue.");
        return;
      }
      dispatch({ type: "history/error", mode, error: err.message });
      throw err;
    }
  }

  async function renameSelectedConversation(id, title) {
    try {
      await renameConversation(id, title);
      await loadHistoryPage(mode);
    } catch (err) {
      if (err.status === 401) {
        await enterGuestMode("Your session expired. Log in to continue.");
        return;
      }
      dispatch({ type: "history/error", mode, error: err.message });
      throw err;
    }
  }

  async function compactSelectedConversation() {
    if (!conversationId) return;
    if (!auth.user) {
      startLogin();
      return;
    }
    const targetMode = mode;
    const targetConversationId = conversationId;
    setIsCompactingContext(true);
    patchWorkspace(targetMode, { error: "", errorCode: "" });
    try {
      const snapshot = await requestContextCompaction(targetConversationId);
      dispatch({
        type: "workspace/snapshot",
        mode: targetMode,
        snapshot,
        expectedId: targetConversationId,
      });
    } catch (err) {
      if (err.status === 401) {
        await enterGuestMode("Your session expired. Log in to continue.");
        return;
      }
      patchWorkspace(targetMode, { error: err.message, errorCode: err.code ?? "" });
    } finally {
      setIsCompactingContext(false);
    }
  }

  const quotaMessage = quotaBlocked && input.trim()
    ? `This run needs ${requiredHits} Mesh hits, but only ${access.quota.remaining} remain.`
    : "";
  const accessMessage = access.status === "error" ? access.error : "";
  const composerError = selectedCountWarning || error || quotaMessage || accessMessage;
  const showLoginAction = isGuest && (quotaBlocked || ["LOGIN_REQUIRED", "GUEST_MESH_QUOTA_EXCEEDED"].includes(errorCode));

  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-canvas text-sm text-primary">
      <TopSettingsBar
        mode={mode}
        onModeChange={changeMode}
        summarizer={summarizer}
        selectedModels={supportedSelectedModels}
        rounds={rounds}
        context={context}
        onContextChange={changeContext}
        isContextSaving={contextSaveState[mode]}
        isLocked={isLocked}
        user={auth.user}
        authStatus={auth.status}
        authError={auth.error}
        isAuthenticating={isAuthenticating}
        onLogin={() => startLogin()}
        onLogout={signOut}
        accessStatus={access.status}
        isAuditableAllowed={isAuditableAllowed}
        quota={isGuest ? access.quota : null}
        executionMode={executionMode}
        onOpenHistory={() => dispatch({ type: "drawer/set", open: true })}
        theme={theme}
        onToggleTheme={toggleTheme}
      />

      <div className="flex min-h-0 flex-1 items-stretch">
        {auth.user ? (
          <ConversationSidebar
            activeConversationId={conversationId}
            history={history}
            isDrawerOpen={chat.drawerOpen}
            mode={mode}
            onCloseDrawer={() => dispatch({ type: "drawer/set", open: false })}
            onDelete={removeConversation}
            onLoadMore={() => loadHistoryPage(mode, { append: true, cursor: history.nextCursor })}
            onNewChat={newChat}
            onRename={renameSelectedConversation}
            onSelect={selectConversation}
          />
        ) : null}

        <div className="chat-pane relative flex min-h-0 min-w-0 flex-1 flex-col">
          <div ref={chatMainRef} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-canvas">
            <Thread
              conversation={conversation}
              mode={mode}
              liveTurns={workspace.liveTurns}
              liveBriefs={workspace.liveBriefs}
              researchActivity={workspace.researchActivity}
              retryingTurnIds={retryingTurnIds}
              onRetryTurn={retryFailedTurn}
              isLoading={isLoading}
              collapseState={collapseState}
              onToggleRound={(roundKey) => patchWorkspace(mode, {
                collapseState: toggleRoundState(collapseState, roundKey),
              })}
            />

            <Composer
              value={input}
              onChange={(nextInput) => patchWorkspace(mode, {
                input: nextInput,
                ...(errorCode ? { error: "", errorCode: "" } : {}),
              })}
              onSubmit={submit}
              onCancel={cancel}
              isLocked={isLocked}
              models={models}
              selectedModels={supportedSelectedModels}
              onToggleModel={toggleModel}
              rounds={rounds}
              onRoundsChange={(nextRounds) => patchWorkspace(mode, { rounds: nextRounds, error: "", errorCode: "" })}
              isSendDisabled={access.status === "loading" || quotaBlocked}
              canCancel={canCancel}
              error={composerError}
              errorAction={showLoginAction ? { label: "Log in", onClick: () => startLogin() } : null}
              areRoundsCollapsed={areRoundsCollapsed}
              onToggleRounds={() => patchWorkspace(mode, {
                collapseState: normalizeCollapseState(toggleAllRoundsState(collapseState, roundKeys)),
              })}
              internetAllowed={internetAllowed}
              internetEnabled={Boolean(internetAllowed && toolAccess[INTERNET_ACCESS])}
              internetUnavailableReason=""
              onRequestInternetLogin={() => startLogin({ type: "internet", mode })}
              onToggleInternet={toggleInternet}
              contextUsage={conversation?.conversation?.contextUsage}
              isAuthenticated={Boolean(auth.user)}
              isCompactingContext={isCompactingContext}
              onCompactContext={compactSelectedConversation}
              onRequestContextLogin={() => startLogin()}
            />
          </div>
          <ScrollToBottomButton scrollRef={chatMainRef} />
        </div>
      </div>
    </main>
  );

  function patchWorkspace(targetMode, patch) {
    dispatch({ type: "workspace/patch", mode: targetMode, patch });
  }
}

function createLoadingAccess() {
  return {
    status: "loading",
    authenticated: false,
    allowedModes: [],
    tools: { internet: false },
    quota: null,
    error: "",
  };
}

function createGuestAccess(error = "") {
  return {
    status: error ? "error" : "ready",
    authenticated: false,
    allowedModes: ["regular"],
    tools: { internet: false },
    quota: null,
    error,
  };
}

function normalizeAccess(payload) {
  return {
    status: "ready",
    authenticated: Boolean(payload?.authenticated),
    allowedModes: Array.isArray(payload?.allowedModes) ? payload.allowedModes : ["regular"],
    tools: { internet: Boolean(payload?.tools?.internet) },
    quota: payload?.quota ?? null,
    error: "",
  };
}

async function fetchIdentityPair() {
  const [authResult, accessResult] = await Promise.allSettled([getCurrentUser(), getAccess()]);
  const user = authResult.status === "fulfilled" ? authResult.value.user : null;
  const access = accessResult.status === "fulfilled" ? accessResult.value : null;
  return {
    user,
    access,
    isMismatched: Boolean(access) && Boolean(user) !== Boolean(access.authenticated),
    error: authResult.status === "rejected" ? authResult.reason.message : "",
    accessError: accessResult.status === "rejected" ? accessResult.reason.message : "",
  };
}

function quotaFromError(error, fallback) {
  if (![error.limit, error.used, error.remaining].every(Number.isFinite)) return fallback;
  return {
    limit: error.limit,
    used: error.used,
    remaining: error.remaining,
    required: error.required,
    unit: "mesh_hits",
  };
}

function runErrorMessage(error) {
  if (!(error instanceof ApiError)) return error.message;
  if (error.code === "LOGIN_REQUIRED") return "Log in to use this feature.";
  if (error.code === "GUEST_QUOTA_UNAVAILABLE") return "Guest usage is temporarily unavailable. Please retry shortly.";
  return error.message;
}

function clearLegacyChatStorage() {
  for (const key of LEGACY_CHAT_STORAGE_KEYS) localStorage.removeItem(key);
}
