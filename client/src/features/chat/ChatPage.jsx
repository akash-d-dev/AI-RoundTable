import { useCallback, useEffect, useMemo, useState } from "react";
import { appendDiscussionToContext } from "../../../../shared/conversation-context.js";
import { DEFAULT_MODELS } from "../../../../shared/contracts.js";
import { cancelDiscussion, createDiscussion, getDiscussion, getModels, openDiscussionEvents } from "../../lib/api.js";
import { Composer } from "./Composer.jsx";
import { Thread } from "./Thread.jsx";
import { TopSettingsBar } from "./TopSettingsBar.jsx";

const DEFAULT_CONTEXT =
  "Models should discuss the user's request directly, challenge weak assumptions, preserve disagreement, and end with a concise summary.";

export function ChatPage() {
  const [mode, setMode] = useState("auditable");
  const [models, setModels] = useState([]);
  const [sessions, setSessions] = useState(() => createModeState());

  const session = sessions[mode];
  const { activePrompt, context, discussionId, error, input, rounds, selectedModels, snapshot } = session;

  const status = snapshot?.discussion?.status ?? (discussionId ? "queued" : "idle");
  const discussionMode = snapshot?.discussion?.mode ?? mode;
  const isLocked = ["queued", "running"].includes(status);
  const canCancel = Boolean(discussionId && isLocked);

  const refresh = useCallback((id = discussionId) => {
    if (!id) return Promise.resolve();
    return getDiscussion(id)
      .then((nextSnapshot) => updateModeSession(mode, (current) => (current.discussionId === id ? { ...current, snapshot: nextSnapshot } : current)))
      .catch((err) => updateModeSession(mode, (current) => ({ ...current, error: err.message })));
  }, [discussionId, mode]);

  useEffect(() => {
    getModels()
      .then(({ models: rows }) => {
        setModels(rows);
      })
      .catch((err) => updateModeSession(mode, (current) => ({ ...current, error: err.message })));
  }, []);

  useEffect(() => {
    if (!discussionId) return undefined;
    refresh(discussionId);
    const close = openDiscussionEvents(discussionId, {
      onEvent: () => refresh(discussionId),
      onError: () => updateModeSession(mode, (current) => ({ ...current, error: "Live stream interrupted. Polling will keep refreshing." })),
    });
    const fallback = setInterval(() => refresh(discussionId), 5000);
    return () => {
      close();
      clearInterval(fallback);
    };
  }, [discussionId, refresh]);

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

    updateModeSession(mode, (current) => ({
      ...current,
      activePrompt: question,
      error: "",
      input: "",
      snapshot: null,
    }));

    try {
      const { discussion } = await createDiscussion({
        question,
        context,
        mode,
        models: selectedModels,
        rounds,
      });
      updateModeSession(mode, (current) => ({
        ...current,
        discussionId: discussion.id,
        snapshot: { discussion, turns: [], brief: null },
      }));
    } catch (err) {
      updateModeSession(mode, (current) => ({ ...current, discussionId: null, error: err.message, input: question }));
    }
  }

  async function cancel() {
    if (!discussionId) return;
    updateModeSession(mode, (current) => ({ ...current, error: "" }));
    try {
      const { snapshot: cancelledSnapshot } = await cancelDiscussion(discussionId);
      updateModeSession(mode, (current) => ({
        ...current,
        context: appendDiscussionToContext(current.context, cancelledSnapshot ?? current.snapshot),
        snapshot: cancelledSnapshot ?? current.snapshot,
      }));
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

      <Thread prompt={activePrompt} snapshot={snapshot} mode={discussionMode} status={status} />

      <Composer
        value={input}
        onChange={(nextInput) => updateModeSession(mode, (current) => ({ ...current, input: nextInput }))}
        onSubmit={submit}
        onCancel={cancel}
        isLocked={isLocked}
        canCancel={canCancel}
        error={selectedCountWarning || error}
      />
    </main>
  );

  function updateModeSession(targetMode, updater) {
    setSessions((current) => ({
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

function createSession() {
  return {
    activePrompt: "",
    context: DEFAULT_CONTEXT,
    discussionId: null,
    error: "",
    input: "",
    rounds: 2,
    selectedModels: DEFAULT_MODELS,
    snapshot: null,
  };
}
