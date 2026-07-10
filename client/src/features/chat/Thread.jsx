import { useEffect, useMemo, useRef } from "react";
import { ModelBubble, StageMarker, UserBubble } from "./MessageBubble.jsx";
import { SummaryBlock } from "./SummaryBlock.jsx";

const EMPTY_STATE = {
  auditable: {
    kicker: "AI Council · Auditable",
    title: "Ask once. Inspect every claim.",
    description:
      "Models answer independently, critique each other, and end with a source-linked brief showing agreements, disagreements, and preserved dissent.",
  },
  regular: {
    kicker: "AI Council · Regular",
    title: "Ask once. Watch models debate.",
    description:
      "Models discuss live across rounds. Follow the thread as it unfolds, then read one concise final summary.",
  },
};

export function Thread({ conversation, mode, collapseState, onToggleRound, isLoading = false }) {
  const bottomRef = useRef(null);
  const exchanges = conversation?.exchanges ?? [];
  const itemCount = exchanges.reduce((count, exchange) => count + exchange.turns.length + Number(Boolean(exchange.brief)), 0);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [itemCount, exchanges.length]);

  if (isLoading) {
    return (
      <section className="mx-auto flex w-full flex-1 flex-col justify-center px-4 py-5" aria-busy="true" aria-label="Loading chat">
        <div className="mx-auto w-full max-w-[1216px] space-y-4">
          <div className="ml-auto h-16 w-[55%] animate-pulse rounded-2xl bg-slate-200/80" />
          <div className="h-24 w-[70%] animate-pulse rounded-2xl bg-slate-100" />
          <div className="h-20 w-[65%] animate-pulse rounded-2xl bg-slate-100" />
          <div className="h-28 w-[75%] animate-pulse rounded-2xl bg-slate-100" />
          <p className="pt-2 text-center text-sm font-semibold text-slate-400">Loading chat…</p>
        </div>
      </section>
    );
  }

  if (!exchanges.length) {
    const copy = EMPTY_STATE[mode] ?? EMPTY_STATE.auditable;
    return (
      <section className="mx-auto flex w-full flex-1 items-center justify-center px-4">
        <div className="max-w-lg text-center">
          <p className="text-sm font-bold uppercase tracking-[0.24em] text-mesh">{copy.kicker}</p>
          <h2 className="mt-4 text-3xl font-bold tracking-tight text-ink">{copy.title}</h2>
          <p className="mt-3 text-base leading-7 text-slate-600">{copy.description}</p>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto w-full flex-1 max-w-[1216px] space-y-7 px-4 py-5">
      {exchanges.map((exchange) => (
        <ExchangeThread
          key={exchange.discussion.id}
          exchange={exchange}
          mode={conversation.conversation.mode}
          compact={collapseState?.compact}
          collapsedRounds={collapseState?.collapsedRounds ?? {}}
          onToggleRound={onToggleRound}
        />
      ))}
      <div ref={bottomRef} />
    </section>
  );
}

function ExchangeThread({ exchange, mode, compact, collapsedRounds, onToggleRound }) {
  const { brief, discussion, turns } = exchange;
  const rounds = useMemo(() => buildRoundGroups(turns, mode), [turns, mode]);
  const isRunning = ["queued", "running"].includes(discussion.status);

  return (
    <div className="space-y-3">
      <UserBubble text={discussion.question} />
      {!compact
        ? rounds.map((round) => {
            const roundKey = `${discussion.id}:${round.number}`;
            const collapsed = Boolean(collapsedRounds[roundKey]);

            return (
              <section key={roundKey} className="space-y-3">
                <StageMarker label={round.label} collapsed={collapsed} onToggle={() => onToggleRound(roundKey)} />
                {!collapsed ? round.turns.map((turn) => <ModelBubble key={turn.id} turn={turn} mode={mode} />) : null}
              </section>
            );
          })
        : null}
      {isRunning && !compact ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 px-3 py-2 text-xs font-semibold text-slate-500">
          Waiting for next model turn...
        </div>
      ) : null}
      {brief ? <SummaryBlock brief={brief} mode={mode} /> : null}
    </div>
  );
}

function buildRoundGroups(turns, mode) {
  const groups = [];
  let currentGroup = null;

  for (const turn of turns) {
    if (!currentGroup || turn.round !== currentGroup.number) {
      currentGroup = {
        number: turn.round,
        label: turn.round === 0 ? "Round 0 · Independent" : `Round ${turn.round} · ${mode === "regular" ? "Debate" : "Critique"}`,
        turns: [],
      };
      groups.push(currentGroup);
    }
    currentGroup.turns.push(turn);
  }

  return groups;
}
