import { useCallback, useEffect, useMemo, useState } from "react";
import { DEFAULT_MODELS } from "../../../../shared/contracts.js";
import { cancelDiscussion, createConversation, createExchange, getConversation, getModels, openDiscussionEvents } from "../../lib/api.js";
import { createCollapseState, normalizeCollapseState, toggleCompactState, toggleRoundState } from "./collapse-state.js";
import { Composer } from "./Composer.jsx";
import { createToolAccessState, INTERNET_ACCESS, toggleToolAccess } from "./tool-access-state.js";
import { Thread } from "./Thread.jsx";
import { TopSettingsBar } from "./TopSettingsBar.jsx";

const DEFAULT_CONTEXT =
  "Models should discuss the user's request directly, challenge weak assumptions, preserve disagreement, and end with a concise summary.";
const MODES = ["regular", "auditable"];
const LEGACY_CHAT_STORAGE_KEYS = ["ai-council:conversation-ids:v1", "ai-council:thread-collapse:v1"];

export function ChatPage() {
  const [mode, setMode] = useState("auditable");
  const [models, setModels] = useState([]);
  const [sessions, setSessions] = useState(createModeState);
  const [collapseStates, setCollapseStates] = useState(createCollapseStates);
  const [toolAccessByMode, setToolAccessByMode] = useState(createToolAccessByMode);

  const session = sessions[mode];
  const collapseState = collapseStates[mode] ?? createCollapseState();
  const toolAccess = toolAccessByMode[mode] ?? createToolAccessState();
  const { context, conversation, conversationId, error, input, isSubmitting, rounds, selectedModels } = session;
  const activeDiscussion = [...(conversation?.exchanges ?? [])]
    .reverse()
    .find((exchange) => ["queued", "running"].includes(exchange.discussion.status))?.discussion;
  const isLocked = isSubmitting || Boolean(activeDiscussion);
  const canCancel = Boolean(activeDiscussion);

  const refreshConversation = useCallback((targetMode = mode, id = conversationId) => {
    if (!id) return Promise.resolve();
    return getConversation(id)
      .then((nextConversation) => {
        updateModeSession(targetMode, (current) =>
          current.conversationId === id
            ? applyConversationSnapshot(current, nextConversation)
            : current,
        );
      })
      .catch((err) => {
        if (err.message === "Conversation not found") {
          updateModeSession(targetMode, (current) =>
            current.conversationId === id ? { ...createSession(), error: "" } : current,
          );
          return;
        }
        updateModeSession(targetMode, (current) => ({ ...current, error: err.message }));
      });
  }, [conversationId, mode]);

  useEffect(() => {
    clearLegacyChatStorage();
    getModels()
      .then(({ models: rows }) => setModels(rows))
      .catch((err) => updateModeSession("auditable", (current) => ({ ...current, error: err.message })));
  }, []);

  useEffect(() => {
    if (!activeDiscussion) return undefined;
    refreshConversation(mode, conversationId);
    const close = openDiscussionEvents(activeDiscussion.id, {
      onEvent: () => refreshConversation(mode, conversationId),
      onError: () => updateModeSession(mode, (current) => ({ ...current, error: "Live stream interrupted. Polling will keep refreshing." })),
    });
    const fallback = setInterval(() => refreshConversation(mode, conversationId), 5000);
    return () => {
      close();
      clearInterval(fallback);
    };
  }, [activeDiscussion?.id, conversationId, mode, refreshConversation]);

  const selectedCountWarning = useMemo(() => {
    if (selectedModels.length < 2) return "Choose at least 2 models.";
    if (selectedModels.length > 5) return "Choose 5 models max.";
    return "";
  }, [selectedModels.length]);

  function toggleModel(id) {
    if (isLocked) return;
    updateModeSession(mode, (current) => {
      if (current.selectedModels.includes(id)) {
        return { ...current, selectedModels: current.selectedModels.filter((model) => model !== id) };
      }
      if (current.selectedModels.length >= 5) return current;
      return { ...current, selectedModels: [...current.selectedModels, id] };
    });
  }

  async function submit(event) {
    event.preventDefault();
    const question = input.trim();
    if (!question || isLocked || selectedCountWarning) return;

    updateModeSession(mode, (current) => ({ ...current, error: "", input: "", isSubmitting: true }));

    try {
      let id = conversationId;
      if (!id) {
        const created = await createConversation({ mode, context });
        id = created.conversation.id;
        updateModeSession(mode, (current) => ({ ...current, conversationId: id, conversation: created }));
      }

      const createdExchange = await createExchange(id, {
        question,
        context,
        models: selectedModels,
        rounds,
        tools: toolAccess,
      });
      updateModeSession(mode, (current) => ({
        ...current,
        context: createdExchange.conversation.conversation.baseContext,
        conversation: createdExchange.conversation,
        conversationId: id,
        isSubmitting: false,
      }));
    } catch (err) {
      updateModeSession(mode, (current) => ({ ...current, error: err.message, input: question, isSubmitting: false }));
    }
  }

  async function cancel() {
    if (!activeDiscussion) return;
    updateModeSession(mode, (current) => ({ ...current, error: "" }));
    try {
      await cancelDiscussion(activeDiscussion.id);
      await refreshConversation(mode, conversationId);
    } catch (err) {
      updateModeSession(mode, (current) => ({ ...current, error: err.message }));
    }
  }

  return (
    <main className="flex min-h-screen flex-col bg-[radial-gradient(circle_at_top_left,#e0e7ff,transparent_26rem),#f8fafc] text-sm">
      <TopSettingsBar
        mode={mode}
        onModeChange={setMode}
        models={models}
        selectedModels={selectedModels}
        onToggleModel={toggleModel}
        rounds={rounds}
        onRoundsChange={(nextRounds) => updateModeSession(mode, (current) => ({ ...current, rounds: nextRounds }))}
        context={context}
        onContextChange={(nextContext) => updateModeSession(mode, (current) => ({ ...current, context: nextContext }))}
        isLocked={isLocked}
      />

      <Thread
        conversation={conversation}
        mode={mode}
        collapseState={collapseState}
        onToggleRound={(roundKey) => updateCollapseState(mode, (current) => toggleRoundState(current, roundKey))}
      />

      <Composer
        value={input}
        onChange={(nextInput) => updateModeSession(mode, (current) => ({ ...current, input: nextInput }))}
        onSubmit={submit}
        onCancel={cancel}
        isLocked={isLocked}
        canCancel={canCancel}
        error={selectedCountWarning || error}
        areRoundsCollapsed={collapseState.compact}
        onToggleRounds={() => updateCollapseState(mode, toggleCompactState)}
        internetEnabled={toolAccess[INTERNET_ACCESS]}
        onToggleInternet={() => updateToolAccess(mode, (current) => toggleToolAccess(current, INTERNET_ACCESS))}
      />
    </main>
  );

  function updateModeSession(targetMode, updater) {
    setSessions((current) => ({ ...current, [targetMode]: updater(current[targetMode]) }));
  }

  function updateCollapseState(targetMode, updater) {
    setCollapseStates((current) => {
      const next = {
        ...current,
        [targetMode]: normalizeCollapseState(updater(current[targetMode])),
      };
      return next;
    });
  }

  function updateToolAccess(targetMode, updater) {
    setToolAccessByMode((current) => ({
      ...current,
      [targetMode]: updater(current[targetMode]),
    }));
  }
}

function createModeState() {
  return {
    regular: createSession(),
    auditable: createSession(),
  };
}

function createCollapseStates() {
  return Object.fromEntries(MODES.map((mode) => [mode, createCollapseState()]));
}

function createToolAccessByMode() {
  return Object.fromEntries(MODES.map((mode) => [mode, createToolAccessState()]));
}

function createSession() {
  return {
    context: DEFAULT_CONTEXT,
    conversation: null,
    conversationId: null,
    error: "",
    input: "",
    isSubmitting: false,
    rounds: 2,
    selectedModels: DEFAULT_MODELS,
  };
}

function applyConversationSnapshot(session, conversation) {
  const latestDiscussion = conversation.exchanges.at(-1)?.discussion;
  return {
    ...session,
    context: conversation.conversation.baseContext,
    conversation,
    rounds: latestDiscussion?.rounds ?? session.rounds,
    selectedModels: latestDiscussion?.models ?? session.selectedModels,
  };
}

function clearLegacyChatStorage() {
  for (const key of LEGACY_CHAT_STORAGE_KEYS) {
    localStorage.removeItem(key);
  }
}
