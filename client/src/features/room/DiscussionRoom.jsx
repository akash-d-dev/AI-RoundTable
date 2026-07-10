import { useCallback, useEffect, useMemo, useState } from "react";
import { cancelDiscussion, getDiscussion, openDiscussionEvents } from "../../lib/api.js";
import { DecisionBrief } from "../brief/DecisionBrief.jsx";
import { TurnCard } from "./TurnCard.jsx";

export function DiscussionRoom({ discussionId, initialSnapshot, loadError, onNewRoom }) {
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const [eventError, setEventError] = useState("");
  const [isCancelling, setIsCancelling] = useState(false);

  const refresh = useCallback(() => {
    getDiscussion(discussionId)
      .then(setSnapshot)
      .catch((error) => setEventError(error.message));
  }, [discussionId]);

  useEffect(() => {
    if (initialSnapshot) setSnapshot(initialSnapshot);
  }, [initialSnapshot]);

  useEffect(() => {
    refresh();
    const close = openDiscussionEvents(discussionId, {
      onEvent: refresh,
      onError: () => setEventError("Live connection interrupted. Snapshot refresh still works."),
    });
    const fallback = setInterval(refresh, 5000);
    return () => {
      close();
      clearInterval(fallback);
    };
  }, [discussionId, refresh]);

  const turns = snapshot?.turns ?? [];
  const grouped = useMemo(() => groupTurns(turns), [turns]);
  const discussion = snapshot?.discussion;
  const completedCount = turns.filter((turn) => turn.status === "completed").length;
  const finalRound = discussion?.completionReason === "all_agents_refrained" ? discussion.endedAtRound : discussion?.rounds;
  const expectedTurns = discussion ? discussion.models.length * ((finalRound ?? discussion.rounds) + 1) : 0;

  async function cancel() {
    setIsCancelling(true);
    setSnapshot((current) => current ? {
      ...current,
      discussion: { ...current.discussion, status: "cancelled", completionReason: "user_stopped" },
    } : current);
    try {
      const result = await cancelDiscussion(discussionId);
      if (result.snapshot) setSnapshot(result.snapshot);
    } finally {
      setIsCancelling(false);
    }
  }

  if (loadError) {
    return <ShellMessage title="Room not found" message={loadError} onNewRoom={onNewRoom} />;
  }

  if (!discussion) {
    return <ShellMessage title="Loading room" message="Fetching discussion snapshot..." />;
  }

  return (
    <section className="mx-auto max-w-7xl px-5 pb-16">
      <div className="mb-6 rounded-[2rem] border border-slate-200 bg-white p-6 shadow-soft">
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div>
            <p className="text-sm font-black uppercase tracking-[0.25em] text-mesh">Live room</p>
            <h2 className="mt-2 text-3xl font-black text-ink">{statusTitle(discussion.status)}</h2>
            <p className="mt-3 max-w-3xl text-slate-600">{discussion.question}</p>
          </div>
          <div className="flex gap-3">
            <button className="focus-ring rounded-2xl border border-slate-200 px-4 py-3 font-bold" onClick={onNewRoom}>
              New room
            </button>
            {["queued", "running"].includes(discussion.status) ? (
              <button
                className="focus-ring rounded-2xl bg-red-600 px-4 py-3 font-bold text-white disabled:bg-slate-300"
                onClick={cancel}
                disabled={isCancelling}
              >
                {isCancelling ? "Stopping..." : "Stop"}
              </button>
            ) : null}
          </div>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-4">
          <Stat label="Status" value={discussion.status} />
          <Stat label="Models" value={discussion.models.length} />
          <Stat label="Turns" value={`${completedCount}/${expectedTurns}`} />
          <Stat
            label="Rounds"
            value={discussion.completionReason === "all_agents_refrained" ? `${discussion.endedAtRound}/${discussion.rounds}` : discussion.rounds}
          />
        </div>

        <div className="mt-5 h-3 overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full rounded-full bg-mesh transition-all"
            style={{ width: `${expectedTurns ? Math.min(100, (turns.length / expectedTurns) * 100) : 0}%` }}
          />
        </div>
        {eventError ? <p className="mt-3 text-sm font-semibold text-amber-700">{eventError}</p> : null}
        {discussion.completionReason === "all_agents_refrained" ? (
          <p className="mt-3 text-sm font-semibold text-slate-600">
            Debate ended early because every agent refrained in round {discussion.endedAtRound}.
          </p>
        ) : null}
      </div>

      {snapshot.brief ? <DecisionBrief brief={snapshot.brief} /> : null}

      <div className="mt-6 grid gap-6">
        {grouped.map(([round, rows]) => (
          <section key={round}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-xl font-black text-ink">{round === 0 ? "Round zero: independent" : `Round ${round}: critique`}</h3>
              <span className="rounded-full bg-white px-3 py-1 text-sm font-bold text-slate-600 shadow-sm">{rows.length} turns</span>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              {rows.map((turn) => (
                <TurnCard key={turn.id} turn={turn} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </section>
  );
}

function groupTurns(turns) {
  const groups = new Map();
  for (const turn of turns) {
    groups.set(turn.round, [...(groups.get(turn.round) ?? []), turn]);
  }
  return [...groups.entries()].sort(([a], [b]) => a - b);
}

function statusTitle(status) {
  return {
    queued: "Queued for Mesh",
    running: "Models are debating",
    completed: "Brief ready",
    failed: "Discussion failed",
    cancelled: "Discussion cancelled",
  }[status];
}

function Stat({ label, value }) {
  return (
    <div className="rounded-2xl bg-slate-50 p-4">
      <p className="text-xs font-black uppercase tracking-widest text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-black text-slate-900">{value}</p>
    </div>
  );
}

function ShellMessage({ title, message, onNewRoom }) {
  return (
    <section className="mx-auto max-w-3xl px-5 pb-16">
      <div className="rounded-[2rem] border border-slate-200 bg-white p-8 text-center shadow-soft">
        <h2 className="text-3xl font-black text-ink">{title}</h2>
        <p className="mt-3 text-slate-600">{message}</p>
        {onNewRoom ? (
          <button className="focus-ring mt-6 rounded-2xl bg-ink px-5 py-3 font-bold text-white" onClick={onNewRoom}>
            Start new room
          </button>
        ) : null}
      </div>
    </section>
  );
}
