import { useCallback, useEffect, useMemo, useState } from "react";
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
  const [selectedModels, setSelectedModels] = useState(DEFAULT_MODELS);
  const [rounds, setRounds] = useState(2);
  const [context, setContext] = useState(DEFAULT_CONTEXT);
  const [input, setInput] = useState("");
  const [activePrompt, setActivePrompt] = useState("");
  const [discussionId, setDiscussionId] = useState(null);
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState("");

  const status = snapshot?.discussion?.status ?? (discussionId ? "queued" : "idle");
  const isLocked = ["queued", "running"].includes(status);
  const canCancel = Boolean(discussionId && isLocked);

  const refresh = useCallback((id = discussionId) => {
    if (!id) return Promise.resolve();
    return getDiscussion(id)
      .then(setSnapshot)
      .catch((err) => setError(err.message));
  }, [discussionId]);

  useEffect(() => {
    getModels()
      .then(({ models: rows }) => {
        setModels(rows);
        setSelectedModels(rows.slice(0, 3).map((model) => model.id));
      })
      .catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    if (!discussionId) return undefined;
    refresh(discussionId);
    const close = openDiscussionEvents(discussionId, {
      onEvent: () => refresh(discussionId),
      onError: () => setError("Live stream interrupted. Polling will keep refreshing."),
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
    setSelectedModels((current) => {
      if (current.includes(id)) return current.filter((model) => model !== id);
      if (current.length >= 5) return current;
      return [...current, id];
    });
  }

  async function submit(event) {
    event.preventDefault();
    const question = input.trim();
    if (!question || isLocked || selectedCountWarning) return;

    setError("");
    setSnapshot(null);
    setActivePrompt(question);

    try {
      const { discussion } = await createDiscussion({
        question,
        context,
        models: selectedModels,
        rounds,
      });
      setDiscussionId(discussion.id);
      setSnapshot({ discussion, turns: [], brief: null });
      setInput("");
    } catch (err) {
      setError(err.message);
      setDiscussionId(null);
    }
  }

  async function cancel() {
    if (!discussionId) return;
    setError("");
    try {
      await cancelDiscussion(discussionId);
      await refresh(discussionId);
    } catch (err) {
      setError(err.message);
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
        onRoundsChange={setRounds}
        context={context}
        onContextChange={setContext}
        isLocked={isLocked}
      />

      <Thread prompt={activePrompt} snapshot={snapshot} mode={mode} status={status} />

      <Composer
        value={input}
        onChange={setInput}
        onSubmit={submit}
        onCancel={cancel}
        isLocked={isLocked}
        canCancel={canCancel}
        error={selectedCountWarning || error}
      />
    </main>
  );
}
