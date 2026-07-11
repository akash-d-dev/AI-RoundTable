import { useEffect, useMemo, useRef } from "react";
import { ModelBubble, StageMarker, UserBubble } from "./MessageBubble.jsx";
import { SummaryBlock } from "./SummaryBlock.jsx";
import { shortModelName } from "./model-labels.js";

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

export function Thread({ conversation, mode, liveTurns = {}, liveBriefs = {}, researchActivity = {}, collapseState, onToggleRound, isLoading = false, autoScroll = true }) {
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
        <div className="mx-auto w-full space-y-4">
          <div className="mx-[5%] h-16 animate-pulse rounded-2xl bg-muted/80" />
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
    <section className="mx-auto w-full flex-1 space-y-7 px-4 pb-5 pt-8">
      {exchanges.map((exchange) => (
        <ExchangeThread
          key={exchange.discussion.id}
          exchange={exchange}
          mode={conversation.conversation.mode}
          liveTurns={Object.values(liveTurns[exchange.discussion.id] ?? {})}
          liveBrief={liveBriefs[exchange.discussion.id] ?? null}
          research={researchActivity[exchange.discussion.id] ?? null}
          collapsedRounds={collapseState?.collapsedRounds ?? {}}
          onToggleRound={onToggleRound}
        />
      ))}
      <div ref={bottomRef} />
    </section>
  );
}

function ExchangeThread({ exchange, mode, liveTurns, liveBrief, research, collapsedRounds, onToggleRound }) {
  const { brief, discussion, turns } = exchange;
  const visibleTurns = useMemo(() => mergeTurns(turns, liveTurns), [turns, liveTurns]);
  const rounds = useMemo(() => buildRoundGroups(visibleTurns, mode), [visibleTurns, mode]);
  const columns = useMemo(() => buildModelColumns(visibleTurns, discussion.models), [visibleTurns, discussion.models]);
  const isSubmitting = discussion.status === "submitting";
  const isRunning = ["queued", "running"].includes(discussion.status);

  return (
    <div className="space-y-3">
      <UserBubble text={discussion.question} />
      {discussion.tools?.internet && research ? <ResearchStatus research={research} /> : null}

      {/* Round labels sit outside the h-scroll so they stay viewport-centered.
          Model columns scroll horizontally per round when they overflow. */}
      {columns.length ? (
        <div className="space-y-2">
          {rounds.map((round) => {
            const roundKey = `${discussion.id}:${round.number}`;
            const collapsed = Boolean(collapsedRounds[roundKey]);
            const turnByModel = new Map(round.turns.map((turn) => [modelKey(turn.model), turn]));

            return (
              <div key={roundKey} className="space-y-2">
                <div className="mx-[5%]">
                  <StageMarker label={round.label} collapsed={collapsed} onToggle={() => onToggleRound(roundKey)} />
                </div>
                {!collapsed ? (
                  <div className="thread-hscroll mx-[5%] overflow-x-auto pb-1">
                    <div
                      className="grid items-start"
                      style={{
                        gridTemplateColumns: `repeat(${columns.length}, minmax(360px, 1fr))`,
                        columnGap: "clamp(1.1rem, 1.4vw, 1.75rem)",
                      }}
                    >
                      {columns.map(({ key }) => {
                        const turn = turnByModel.get(key);
                        return turn ? (
                          <ModelBubble key={`${roundKey}-${key}`} turn={turn} mode={mode} />
                        ) : (
                          <div
                            key={`${roundKey}-${key}`}
                            className="rounded-2xl border border-dashed border-line bg-surface/50 px-4 py-4 text-xs font-medium text-quaternary"
                          >
                            No response this round
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {mode === "regular" && discussion.completionReason === "all_agents_refrained" ? (
        <div className="mx-[5%] rounded-xl border border-line bg-subtle px-3 py-2 text-sm font-semibold text-secondary" role="status">
          All models refrained in round {discussion.endedAtRound}. The council ended the debate early.
        </div>
      ) : null}
      {isSubmitting || isRunning ? (
        <div
          className="mx-[5%] flex items-center gap-2 rounded-2xl border border-dashed border-line-strong bg-surface/70 px-3 py-2 text-xs font-semibold text-tertiary"
          role="status"
        >
          <span className="h-2 w-2 animate-pulse rounded-full bg-mesh" aria-hidden="true" />
          {isSubmitting
            ? "Sending message..."
            : liveBrief?.status === "retrying"
              ? `Retrying final summary (${liveBrief.attempt}/${liveBrief.maxAttempts})...`
              : liveBrief
                ? "Building final summary..."
                : visibleTurns.length
                  ? "Waiting for next model turn..."
                  : "Agents are preparing responses..."}
        </div>
      ) : null}
      {liveBrief && mode === "auditable" ? (
        <div className="mx-[5%] rounded-2xl border border-dashed border-line-strong bg-surface/70 px-4 py-3 text-sm font-semibold text-tertiary">
          Building auditable summary...
        </div>
      ) : null}
      {/* Final summary inset from sidebar / right edge so it doesn't pack edge-to-edge. */}
      {brief || (liveBrief?.content && mode === "regular") ? (
        <section className="mx-[10%] space-y-3">
          <StageMarker label={summaryStageLabel(brief, liveBrief, mode)} />
          <SummaryBlock
            brief={brief ?? { status: liveBrief.status, payload: emptyBriefPayload(liveBrief.content) }}
            mode={mode}
            turns={visibleTurns}
          />
        </section>
      ) : null}
      {discussion.status === "cancelled" ? (
        <div className="mx-[5%] rounded-xl border border-line bg-subtle px-3 py-2 text-xs font-semibold text-tertiary">
          Generation stopped
        </div>
      ) : null}
    </div>
  );
}

function ResearchStatus({ research }) {
  if (research.status === "searching") {
    return (
      <div className="mx-[5%] flex items-center gap-2 rounded-xl border border-line bg-subtle px-3 py-2 text-xs font-semibold text-tertiary" role="status">
        <span className="h-2 w-2 animate-pulse rounded-full bg-mesh" aria-hidden="true" />
        Searching current sources...
      </div>
    );
  }
  if (research.status === "failed") {
    return <div className="mx-[5%] rounded-xl border border-line bg-subtle px-3 py-2 text-xs font-semibold text-tertiary" role="status">Internet research could not be completed.</div>;
  }
  const sources = research.sources ?? [];
  return (
    <details className="mx-[5%] rounded-xl border border-line bg-subtle px-3 py-2 text-xs text-tertiary">
      <summary className="cursor-pointer font-semibold text-secondary">
        Internet research · {research.resultCount || sources.length} sources
      </summary>
      {sources.length ? (
        <ul className="mt-2 space-y-1.5">
          {sources.map((source) => (
            <li key={source.url}>
              <a className="font-medium text-mesh underline underline-offset-2" href={source.url} target="_blank" rel="noreferrer">
                {source.title || source.url}
              </a>
            </li>
          ))}
        </ul>
      ) : <p className="mt-2">No source links were returned.</p>}
    </details>
  );
}

function mergeTurns(turns, liveTurns) {
  const rows = new Map(turns.map((turn) => [turn.id, turn]));
  liveTurns.forEach((turn) => rows.set(turn.id, turn));
  return [...rows.values()].sort((left, right) => left.round - right.round || left.createdAt?.localeCompare(right.createdAt ?? "") || 0);
}

// Identifies a model across turns (columns key). Prefer the Mesh model id
// string so columns align with discussion.models; fall back to short name.
function modelKey(model) {
  if (typeof model === "string") return model;
  return model?.id ?? shortModelName(model);
}

// Builds the ordered column list: models in the discussion's declared order
// first, then any others in first-appearance order. Only models that have at
// least one turn become columns.
function buildModelColumns(turns, modelIds) {
  const modelByKey = new Map();
  const appearance = [];
  for (const turn of turns) {
    const model = turn.model;
    if (!model) continue;
    const key = modelKey(model);
    if (!modelByKey.has(key)) {
      modelByKey.set(key, model);
      appearance.push(key);
    }
  }
  const orderedKeys = [];
  for (const id of modelIds ?? []) {
    if (modelByKey.has(id) && !orderedKeys.includes(id)) orderedKeys.push(id);
  }
  for (const key of appearance) {
    if (!orderedKeys.includes(key)) orderedKeys.push(key);
  }
  return orderedKeys.map((key) => ({ key, model: modelByKey.get(key) }));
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
