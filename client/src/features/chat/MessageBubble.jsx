import { shortModelName } from "./model-labels.js";
import { MarkdownContent } from "./MarkdownContent.jsx";

export function UserBubble({ text }) {
  return (
    <article className="mx-[5%] w-fit max-w-[90%] rounded-2xl bg-muted px-5 py-3 text-[15.5px] leading-7 text-primary shadow-surface">
      <p className="whitespace-pre-wrap">{text}</p>
    </article>
  );
}

export function StageMarker({ label, collapsed = false, onToggle }) {
  const pillClass =
    "inline-flex items-center gap-1.5 rounded-full border border-line bg-elevated px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-tertiary";

  return (
    <div className="flex items-center gap-2 py-1">
      <div className="h-px flex-1 bg-line" />
      {onToggle ? (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          aria-label={`${collapsed ? "Expand" : "Collapse"} ${label}`}
          className={`focus-ring ${pillClass} transition hover:border-line-strong hover:text-secondary`}
        >
          {label}
          <span aria-hidden="true" className="text-sm leading-none">{collapsed ? "+" : "−"}</span>
        </button>
      ) : (
        <span className={pillClass}>{label}</span>
      )}
      <div className="h-px flex-1 bg-line" />
    </div>
  );
}

export function ModelBubble({ turn, mode, onRetry, isRetrying = false }) {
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
    payload.risks?.length ||
    payload.openQuestions?.length ||
    payload.challengedClaimIds?.length ||
    payload.strongestDisagreement ||
    payload.retainedDissent ||
    payload.newInsight ||
    payload.changedPosition;
  const missingAuditablePayload = mode === "auditable" && !isStreaming && !refrained && !turn.error && !payload.position && !hasDetails;

  if (refrained && mode === "regular") {
    const modelName = shortModelName(turn.model);
    return (
      <article
        id={`turn-${turn.id}`}
        className="scroll-mt-28 flex items-center gap-2 rounded-xl border border-line bg-subtle px-3 py-2 text-sm text-tertiary"
        aria-label={`${modelName} refrained in round ${turn.round}`}
      >
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-quaternary" aria-hidden="true" />
        <p><span className="font-semibold text-secondary">{modelName}</span> refrained - no new point to add this round.</p>
      </article>
    );
  }

  return (
    <article
      id={`turn-${turn.id}`}
      className="scroll-mt-28 flex max-h-[525px] flex-col rounded-2xl border border-line bg-surface px-5 py-4 text-[15.5px] shadow-surface"
    >
      <div className="mb-1 flex shrink-0 flex-wrap items-center gap-2 text-[11px]">
        <span className="font-semibold text-secondary">{shortModelName(turn.model)}</span>
        <span className="text-quaternary">·</span>
        <span className="font-medium text-tertiary">
          round {turn.round} · {isStreaming ? "responding" : `${turn.latencyMs ?? 0}ms`}
        </span>
        {isStopped ? <span className="rounded-full bg-amber-50 px-2 py-0.5 font-bold text-amber-700">stopped</span> : null}
      </div>

      <div className="model-bubble-scroll min-h-0 flex-1 overflow-y-auto pr-1">
        {turn.error ? (
          <div className="rounded-xl bg-red-50 px-2 py-2 text-xs font-semibold text-red-700 dark:bg-red-950/40 dark:text-red-300" role="alert">
            <p>An error occurred while generating this model response.</p>
            {onRetry ? (
              <button
                type="button"
                className="focus-ring mt-2 rounded-lg border border-red-200 bg-surface px-2.5 py-1 font-bold text-red-700 hover:bg-red-100 disabled:cursor-wait disabled:opacity-60 dark:border-red-800 dark:text-red-200 dark:hover:bg-red-950"
                onClick={() => onRetry(turn)}
                disabled={isRetrying}
              >
                {isRetrying ? "Retrying..." : "Retry response"}
              </button>
            ) : null}
          </div>
        ) : missingAuditablePayload ? (
          <p className="rounded-xl bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-950/40 dark:text-amber-200" role="status">
            This model response could not be structured.
          </p>
        ) : refrained ? (
          <p className="rounded-xl bg-subtle px-3 py-2 text-sm italic text-tertiary">Refrained from speaking this round.</p>
        ) : isStreaming && mode === "auditable" ? (
          <p className="animate-pulse rounded-xl bg-subtle px-3 py-2 text-sm text-tertiary">Structuring response...</p>
        ) : isStreaming && !text ? (
          <p className="animate-pulse rounded-xl bg-subtle px-3 py-2 text-sm text-tertiary">Responding...</p>
        ) : (
          <MarkdownContent text={text} className="leading-7 text-secondary" />
        )}

        {mode === "auditable" && !isStreaming && !refrained && hasDetails ? (
          <details className="mt-2 rounded-xl bg-subtle px-2 py-1 text-xs text-tertiary">
            <summary className="cursor-pointer font-bold text-secondary">Details</summary>
            <DetailList label="Claims" items={claims.map((claim) => `${claim.confidence}: ${claim.text}`)} />
            <DetailList label="Assumptions" items={payload.assumptions ?? []} />
            <DetailList label="Uncertainties" items={payload.uncertainties ?? []} />
            <DetailList label="Risks" items={payload.risks ?? []} />
            <DetailList label="Open questions" items={payload.openQuestions ?? []} />
            <DetailList label="Challenged claims" items={payload.challengedClaimIds ?? []} />
            {payload.strongestDisagreement ? (
              <p className="mt-2">
                <span className="font-bold">Disagreement:</span> {payload.strongestDisagreement}
              </p>
            ) : null}
            {payload.retainedDissent ? (
              <p className="mt-2">
                <span className="font-bold">Retained dissent:</span> {payload.retainedDissent}
              </p>
            ) : null}
            {payload.newInsight ? (
              <p className="mt-2">
                <span className="font-bold">New insight:</span> {payload.newInsight}
              </p>
            ) : null}
            {payload.changedPosition ? (
              <p className="mt-2">
                <span className="font-bold">Changed:</span> {payload.changeReason || "Position changed after peer review."}
              </p>
            ) : null}
          </details>
        ) : null}
      </div>
    </article>
  );
}

function DetailList({ label, items }) {
  if (!items.length) return null;
  return (
    <div className="mt-2">
      <p className="font-bold text-secondary">{label}</p>
      <ul className="mt-1 list-disc space-y-1 pl-4">
        {items.map((item, index) => (
          <li key={`${label}-${index}`}>{item}</li>
        ))}
      </ul>
    </div>
  );
}
