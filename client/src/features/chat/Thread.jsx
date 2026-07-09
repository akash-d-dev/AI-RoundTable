import { useEffect, useMemo, useRef } from "react";
import { ModelBubble, StageMarker, UserBubble } from "./MessageBubble.jsx";
import { SummaryBlock } from "./SummaryBlock.jsx";

export function Thread({ prompt, snapshot, mode, status }) {
  const bottomRef = useRef(null);
  const turns = snapshot?.turns ?? [];
  const brief = snapshot?.brief;
  const items = useMemo(() => buildThreadItems(turns), [turns]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns.length, brief?.status, status]);

  if (!prompt && !turns.length) {
    return (
      <section className="mx-auto flex min-h-[calc(100vh-13rem)] max-w-3xl items-center justify-center px-3">
        <div className="max-w-md text-center">
          <p className="text-xs font-bold uppercase tracking-[0.24em] text-mesh">AI Council</p>
          <h2 className="mt-3 text-2xl font-bold tracking-tight text-ink">Ask once. Watch models debate.</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Auditable mode keeps claims, disagreements, and citations. Regular mode keeps the discussion cleaner.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto min-h-[calc(100vh-13rem)] max-w-3xl space-y-3 px-3 py-4">
      {prompt ? <UserBubble text={prompt} /> : null}

      {items.map((item) =>
        item.type === "stage" ? (
          <StageMarker key={item.key} label={item.label} />
        ) : (
          <ModelBubble key={item.turn.id} turn={item.turn} mode={mode} />
        ),
      )}

      {["queued", "running"].includes(status) ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 px-3 py-2 text-xs font-semibold text-slate-500">
          Waiting for next model turn...
        </div>
      ) : null}

      {brief ? <SummaryBlock brief={brief} mode={mode} /> : null}
      <div ref={bottomRef} />
    </section>
  );
}

function buildThreadItems(turns) {
  const items = [];
  let currentRound = null;

  for (const turn of turns) {
    if (turn.round !== currentRound) {
      currentRound = turn.round;
      items.push({
        type: "stage",
        key: `stage-${turn.round}`,
        label: turn.round === 0 ? "Round 0 · Independent" : `Round ${turn.round} · Critique`,
      });
    }
    items.push({ type: "turn", turn });
  }

  return items;
}
