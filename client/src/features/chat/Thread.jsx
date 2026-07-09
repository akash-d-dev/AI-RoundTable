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

export function Thread({ prompt, snapshot, mode, status }) {
  const bottomRef = useRef(null);
  const turns = snapshot?.turns ?? [];
  const brief = snapshot?.brief;
  const items = useMemo(() => buildThreadItems(turns, mode), [turns, mode]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns.length, brief?.status, status]);

  if (!prompt && !turns.length) {
    const copy = EMPTY_STATE[mode] ?? EMPTY_STATE.auditable;

    return (
      <section className="mx-auto flex min-h-[calc(100vh-13rem)] max-w-3xl items-center justify-center px-4">
        <div className="max-w-lg text-center">
          <p className="text-sm font-bold uppercase tracking-[0.24em] text-mesh">{copy.kicker}</p>
          <h2 className="mt-4 text-3xl font-bold tracking-tight text-ink">{copy.title}</h2>
          <p className="mt-3 text-base leading-7 text-slate-600">{copy.description}</p>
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

function buildThreadItems(turns, mode) {
  const items = [];
  let currentRound = null;

  for (const turn of turns) {
    if (turn.round !== currentRound) {
      currentRound = turn.round;
      items.push({
        type: "stage",
        key: `stage-${turn.round}`,
        label: turn.round === 0 ? "Round 0 · Independent" : `Round ${turn.round} · ${mode === "regular" ? "Debate" : "Critique"}`,
      });
    }
    items.push({ type: "turn", turn });
  }

  return items;
}
