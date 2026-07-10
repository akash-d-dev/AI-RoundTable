import { shortModelName } from "./model-labels.js";
import { MarkdownContent } from "./MarkdownContent.jsx";

export function UserBubble({ text }) {
  return (
    <article className="ml-auto max-w-[88%] rounded-2xl bg-ink px-5 py-3 text-[15.5px] leading-7 text-white shadow-sm">
      <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-300">You</p>
      <p className="whitespace-pre-wrap">{text}</p>
    </article>
  );
}

export function StageMarker({ label, collapsed, onToggle }) {
  return (
    <div className="flex items-center gap-2 py-1">
      <div className="h-px flex-1 bg-slate-200" />
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={!collapsed}
        aria-label={`${collapsed ? "Expand" : "Collapse"} ${label}`}
        className="focus-ring inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-500 transition hover:border-slate-300 hover:text-slate-700"
      >
        {label}
        <span aria-hidden="true" className="text-sm leading-none">{collapsed ? "+" : "−"}</span>
      </button>
      <div className="h-px flex-1 bg-slate-200" />
    </div>
  );
}

export function ModelBubble({ turn, mode }) {
  const payload = turn.payload ?? {};
  const refrained = Boolean(payload.refrained);
  const isStreaming = turn.status === "streaming";
  const isStopped = turn.status === "stopped";
  const text = payload.position || turn.content || "";
  const claims = payload.claims ?? [];
  const hasDetails =
    claims.length ||
    payload.assumptions?.length ||
    payload.uncertainties?.length ||
    payload.strongestDisagreement ||
    payload.changedPosition;

  return (
    <article
      id={`turn-${turn.id}`}
      className="scroll-mt-28 rounded-2xl border border-slate-200 bg-white px-5 py-4 text-[15.5px] shadow-sm"
    >
      <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px]">
        <span className="font-semibold text-slate-600">{shortModelName(turn.model)}</span>
        <span className="text-slate-400">·</span>
        <span className="font-medium text-slate-500">
          round {turn.round} · {isStreaming ? "responding" : `${turn.latencyMs ?? 0}ms`}
        </span>
        {isStopped ? <span className="rounded-full bg-amber-50 px-2 py-0.5 font-bold text-amber-700">stopped</span> : null}
      </div>

      {turn.error ? (
        <p className="rounded-xl bg-red-50 px-2 py-1 text-xs font-semibold text-red-700">{turn.error}</p>
      ) : refrained ? (
        <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm italic text-slate-500">Refrained from speaking this round.</p>
      ) : isStreaming && mode === "auditable" ? (
        <p className="animate-pulse rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-500">Structuring response...</p>
      ) : isStreaming && !text ? (
        <p className="animate-pulse rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-500">Responding...</p>
      ) : (
        <MarkdownContent text={text} className="leading-7 text-slate-800" />
      )}

      {mode === "auditable" && !isStreaming && !refrained && hasDetails ? (
        <details className="mt-2 rounded-xl bg-slate-50 px-2 py-1 text-xs text-slate-600">
          <summary className="cursor-pointer font-bold text-slate-700">Details</summary>
          <DetailList label="Claims" items={claims.map((claim) => `${claim.confidence}: ${claim.text}`)} />
          <DetailList label="Assumptions" items={payload.assumptions ?? []} />
          <DetailList label="Uncertainty" items={payload.uncertainties ?? []} />
          {payload.strongestDisagreement ? (
            <p className="mt-2">
              <span className="font-bold">Disagreement:</span> {payload.strongestDisagreement}
            </p>
          ) : null}
          {payload.changedPosition ? (
            <p className="mt-2">
              <span className="font-bold">Changed:</span> {payload.changeReason || "Position changed after peer review."}
            </p>
          ) : null}
        </details>
      ) : null}
    </article>
  );
}

function DetailList({ label, items }) {
  if (!items.length) return null;
  return (
    <div className="mt-2">
      <p className="font-bold text-slate-700">{label}</p>
      <ul className="mt-1 list-disc space-y-1 pl-4">
        {items.map((item, index) => (
          <li key={`${label}-${index}`}>{item}</li>
        ))}
      </ul>
    </div>
  );
}
