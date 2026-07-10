import { useState } from "react";

const EMPTY_USAGE = {
  usedTokens: 0,
  limitTokens: 100_000,
  percentUsed: 0,
  remainingTokens: 100_000,
  estimated: true,
  autoCompactAt: 80_000,
  compactedAt: null,
  compactionCount: 0,
  canCompact: false,
  status: "ready",
  warning: null,
};

export function ContextWindowTracker({ usage, isLocked, isAuthenticated, isCompacting, onCompact, onLogin }) {
  const [isOpen, setIsOpen] = useState(false);
  const value = { ...EMPTY_USAGE, ...(usage ?? {}) };
  const percent = Math.min(100, Math.max(0, value.percentUsed));
  const remainingPercent = Math.max(0, 100 - percent);
  const compacting = isCompacting || value.status === "compacting";
  const tone = contextTone(percent);
  const compactDisabled = isLocked || compacting || !value.canCompact;

  function compact() {
    setIsOpen(false);
    onCompact();
  }

  function login() {
    setIsOpen(false);
    onLogin();
  }

  return (
    <div className="relative">
      <button
        type="button"
        aria-label={`Context window ${percent}% used`}
        aria-expanded={isOpen}
        title={`Context window: ${percent}% used`}
        onClick={() => setIsOpen((open) => !open)}
        className="focus-ring grid h-8 w-8 place-items-center rounded-lg text-tertiary transition hover:bg-subtle"
      >
        {compacting ? (
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-line-strong border-t-mesh" />
        ) : (
          <svg viewBox="0 0 24 24" aria-hidden="true" className="h-6 w-6 -rotate-90">
            <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="4" className="text-line-strong" />
            <circle
              cx="12"
              cy="12"
              r="8"
              fill="none"
              stroke="currentColor"
              strokeWidth="4"
              strokeLinecap="round"
              pathLength="100"
              strokeDasharray={`${percent} 100`}
              className={tone.ring}
            />
          </svg>
        )}
      </button>

      {isOpen ? (
        <div className="absolute bottom-full right-0 z-40 mb-3 w-72 rounded-2xl border border-line bg-elevated p-4 text-sm shadow-menu">
          <p className="font-semibold text-tertiary">Context window</p>
          <p className={`mt-1 text-lg font-bold ${tone.text}`}>{percent}% used ({remainingPercent}% left)</p>
          <p className="mt-1 text-base font-semibold text-primary">
            {formatTokens(value.usedTokens)} / {formatTokens(value.limitTokens)} estimated tokens
          </p>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-subtle">
            <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${percent}%` }} />
          </div>
          <p className="mt-3 text-xs leading-5 text-tertiary">
            Auto-compacts at {Math.round((value.autoCompactAt / value.limitTokens) * 100)}%. Recent exchanges stay raw.
          </p>
          {value.compactedAt ? (
            <p className="mt-1 text-xs text-tertiary">Last compacted {formatDate(value.compactedAt)}</p>
          ) : null}
          {value.warning ? <p className="mt-2 text-xs font-semibold text-red-700 dark:text-red-400">{value.warning}</p> : null}
          {isAuthenticated ? (
            <button
              type="button"
              disabled={compactDisabled}
              onClick={compact}
              className="focus-ring mt-3 w-full rounded-xl border border-line bg-surface px-3 py-2 font-bold text-primary hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-50"
            >
              {compacting ? "Compacting..." : value.canCompact ? "Compact now" : "Nothing to compact"}
            </button>
          ) : (
            <button
              type="button"
              onClick={login}
              className="focus-ring mt-3 w-full rounded-xl border border-line bg-surface px-3 py-2 font-bold text-primary hover:bg-subtle"
            >
              Log in to compact
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function contextTone(percent) {
  if (percent >= 80) return { ring: "text-red-500", text: "text-red-700 dark:text-red-400", bar: "bg-red-500" };
  if (percent >= 70) return { ring: "text-amber-500", text: "text-amber-700 dark:text-amber-400", bar: "bg-amber-500" };
  return { ring: "text-mesh", text: "text-primary", bar: "bg-mesh" };
}

export function formatTokens(tokens) {
  if (tokens >= 1000) return `${Math.round(tokens / 1000)}k`;
  return String(tokens);
}

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "recently" : date.toLocaleString();
}
