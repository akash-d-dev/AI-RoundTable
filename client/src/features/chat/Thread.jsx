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

export function Thread({ conversation, mode, liveTurns = {}, liveBriefs = {}, collapseState, onToggleRound, isLoading = false, autoScroll = true }) {
  const bottomRef = useRef(null);
  const exchanges = conversation?.exchanges ?? [];
  const liveSize = Object.values(liveTurns).reduce(
    (count, turns) => count + Object.values(turns).reduce((total, turn) => total + 1 + (turn.content?.length ?? 0), 0),
    0,
  ) + Object.values(liveBriefs).reduce((count, brief) => count + (brief.content?.length ?? 0), 0);
  const itemCount = exchanges.reduce((count, exchange) => count + exchange.turns.length + Number(Boolean(exchange.brief)), 0) + liveSize;

  useEffect(() => {
    if (!autoScroll) return;
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [autoScroll, itemCount, exchanges.length]);

  if (isLoading) {
    return (
      <section className="mx-auto flex w-full flex-1 flex-col justify-center px-4 py-5" aria-busy="true" aria-label="Loading chat">
        <div className="mx-auto w-full max-w-[1216px] space-y-4">
          <div className="ml-auto h-16 w-[55%] animate-pulse rounded-2xl bg-muted/80" />
          <div className="h-24 w-[70%] animate-pulse rounded-2xl bg-subtle" />
          <div className="h-20 w-[65%] animate-pulse rounded-2xl bg-subtle" />
          <div className="h-28 w-[75%] animate-pulse rounded-2xl bg-subtle" />
          <p className="pt-2 text-center text-sm font-semibold text-quaternary">Loading chat…</p>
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
          <h2 className="mt-4 text-3xl font-bold tracking-tight text-primary">{copy.title}</h2>
          <p className="mt-3 text-base leading-7 text-tertiary">{copy.description}</p>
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
          liveTurns={Object.values(liveTurns[exchange.discussion.id] ?? {})}
          liveBrief={liveBriefs[exchange.discussion.id] ?? null}
          collapsedRounds={collapseState?.collapsedRounds ?? {}}
          onToggleRound={onToggleRound}
        />
      ))}
      <div ref={bottomRef} />
    </section>
  );
}

function ExchangeThread({ exchange, mode, liveTurns, liveBrief, collapsedRounds, onToggleRound }) {
  const { brief, discussion, turns } = exchange;
  const visibleTurns = useMemo(() => mergeTurns(turns, liveTurns), [turns, liveTurns]);
  const rounds = useMemo(() => buildRoundGroups(visibleTurns, mode), [visibleTurns, mode]);
  const isSubmitting = discussion.status === "submitting";
  const isRunning = ["queued", "running"].includes(discussion.status);

  return (
    <div className="space-y-3">
      <UserBubble text={discussion.question} />
      {rounds.map((round) => {
        const roundKey = `${discussion.id}:${round.number}`;
        const collapsed = Boolean(collapsedRounds[roundKey]);

        return (
          <section key={roundKey} className="space-y-3">
            <StageMarker label={round.label} collapsed={collapsed} onToggle={() => onToggleRound(roundKey)} />
            {!collapsed ? round.turns.map((turn) => <ModelBubble key={turn.id} turn={turn} mode={mode} />) : null}
          </section>
        );
      })}
      {mode === "regular" && discussion.completionReason === "all_agents_refrained" ? (
        <div className="rounded-xl border border-line bg-subtle px-3 py-2 text-sm font-semibold text-secondary" role="status">
          All models refrained in round {discussion.endedAtRound}. The council ended the debate early.
        </div>
      ) : null}
      {isSubmitting || isRunning ? (
        <div
          className="flex items-center gap-2 rounded-2xl border border-dashed border-line-strong bg-surface/70 px-3 py-2 text-xs font-semibold text-tertiary"
          role="status"
        >
          <span className="h-2 w-2 animate-pulse rounded-full bg-mesh" aria-hidden="true" />
          {isSubmitting
            ? "Sending message..."
            : visibleTurns.length
              ? "Waiting for next model turn..."
              : "Agents are preparing responses..."}
        </div>
      ) : null}
      {liveBrief && mode === "auditable" ? (
        <div className="rounded-2xl border border-dashed border-line-strong bg-surface/70 px-4 py-3 text-sm font-semibold text-tertiary">
          Building auditable summary...
        </div>
      ) : null}
      {brief || (liveBrief?.content && mode === "regular") ? (
        <section className="space-y-3">
          <StageMarker label={summaryStageLabel(brief, liveBrief, mode)} />
          <SummaryBlock
            brief={brief ?? { status: liveBrief.status, payload: emptyBriefPayload(liveBrief.content) }}
            mode={mode}
            turns={visibleTurns}
          />
        </section>
      ) : null}
      {discussion.status === "cancelled" ? (
        <div className="rounded-xl border border-line bg-subtle px-3 py-2 text-xs font-semibold text-tertiary">
          Generation stopped
        </div>
      ) : null}
    </div>
  );
}

function mergeTurns(turns, liveTurns) {
  const rows = new Map(turns.map((turn) => [turn.id, turn]));
  liveTurns.forEach((turn) => rows.set(turn.id, turn));
  return [...rows.values()].sort((left, right) => left.round - right.round || left.createdAt?.localeCompare(right.createdAt ?? "") || 0);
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

function summaryStageLabel(brief, liveBrief, mode) {
  if (mode === "auditable") return "Auditable summary";
  const status = brief?.status ?? liveBrief?.status;
  if (status === "streaming") return "Writing summary";
  if (status === "stopped") return "Summary stopped";
  return "Final summary";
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
