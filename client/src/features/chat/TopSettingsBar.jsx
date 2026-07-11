import { estimateMeshCalls } from "../../../../shared/contracts.js";
import { AccountMenu } from "./AccountMenu.jsx";
import { shortModelName } from "./model-labels.js";

export function TopSettingsBar({
  mode,
  onModeChange,
  summarizer,
  // still needed to compute the Mesh-hit estimate; model/round *selection*
  // moved into the Composer's ModelPicker.
  selectedModels,
  rounds,
  context,
  onContextChange,
  isContextSaving,
  isLocked,
  user,
  authStatus,
  authError,
  isAuthenticating,
  onLogin,
  onLogout,
  accessStatus,
  isAuditableAllowed,
  quota,
  executionMode,
  onOpenHistory,
  theme,
  onToggleTheme,
}) {
  const meshCalls = estimateMeshCalls(selectedModels.length, rounds);

  return (
    <section className="top-settings-bar relative z-50 shrink-0 border-b border-line bg-canvas/95 px-4 py-2 backdrop-blur">
      <div className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3.5 gap-y-2 md:grid-cols-[auto_minmax(0,1fr)_auto]">
        <div className="col-span-2 min-w-0 md:col-span-1">
          <h1 className="text-[15.3px] font-bold tracking-tight text-primary">AI Council</h1>
          <p className="text-[12.6px] font-medium text-tertiary">Mesh-routed multi-model chat</p>
        </div>

        <div className="order-3 col-span-2 flex flex-wrap items-center justify-center gap-1.5 text-[13px] md:order-none md:col-span-1">
          {summarizer ? (
            <>
              <span className="font-semibold text-tertiary">Summarizer</span>
              <span
                className="rounded-full border border-line bg-subtle px-3 py-[4.5px] font-semibold text-secondary"
                title={`${summarizer.label} · ${summarizer.provider} · fixed final summarizer`}
              >
                {shortModelName(summarizer)}
              </span>
            </>
          ) : null}

          <span className="rounded-full border border-line bg-subtle px-3 py-[4.5px] font-bold text-secondary" title="Estimated Mesh API calls for this chat">
            Mesh hits: {meshCalls}
          </span>

          {/* {executionMode === "compare-demo" ? (
            <span
              className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-[4.5px] text-[11px] font-bold text-amber-800"
              title="Diagnostic mode uses real Mesh Compare calls that may still be billed"
            >
              Compare demo · billable
            </span>
          ) : null} */}

          {quota ? (
            <span className="rounded-full bg-amber-50 px-2.5 py-[4.5px] text-[11px] font-bold text-amber-700">
              {quota.remaining}/{quota.limit} free hits left
            </span>
          ) : null}

          <details className="relative">
            <summary
              aria-busy={isContextSaving}
              className="flex cursor-pointer list-none items-center gap-1.5 rounded-full px-2 py-[4.5px] font-semibold text-tertiary hover:bg-subtle"
            >
              {isContextSaving ? <span className="h-3 w-3 animate-spin rounded-full border-2 border-line-strong border-t-secondary" /> : null}
              <span>+ context</span>
            </summary>
            <div className="absolute right-0 top-full z-30 mt-2 w-[min(32rem,calc(100vw-2rem))] rounded-xl border border-line bg-elevated p-3 shadow-menu">
              <textarea
                className="focus-ring min-h-24 w-full resize-y rounded-xl border border-line bg-surface p-3 text-base text-primary placeholder:text-quaternary"
                disabled={isLocked}
                value={context}
                onChange={(event) => onContextChange(event.target.value)}
                maxLength={16000}
                placeholder="Optional context for all models..."
              />
            </div>
          </details>
        </div>

        <div className="order-2 col-span-2 flex w-full items-center justify-between gap-1.5 md:order-none md:col-span-1 md:w-auto md:justify-self-end">
          {user ? (
            <button
              type="button"
              onClick={onOpenHistory}
              aria-label="Open chat history"
              className="focus-ring grid h-9 w-9 place-items-center rounded-xl border border-line bg-elevated text-secondary shadow-surface lg:hidden"
            >
              <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4 fill-none stroke-current stroke-[1.8]">
                <path d="M4 5h12M4 10h12M4 15h12" />
              </svg>
            </button>
          ) : null}
          <div className="flex items-center gap-1 rounded-2xl border border-line bg-elevated p-1 text-[13px] shadow-surface">
            {["regular", "auditable"].map((value) => (
              <button
                key={value}
                type="button"
                disabled={value === "auditable" && accessStatus === "loading"}
                onClick={() => onModeChange(value)}
                className={`focus-ring rounded-xl px-3 py-[6px] font-semibold capitalize transition ${
                  mode === value ? "bg-strong text-on-strong" : "text-secondary hover:bg-subtle"
                } disabled:cursor-wait disabled:opacity-50`}
              >
                {value}
                {value === "auditable" && accessStatus !== "loading" && !isAuditableAllowed ? (
                  <svg viewBox="0 0 20 20" aria-hidden="true" className="ml-1 inline h-3 w-3 fill-none stroke-current stroke-2">
                    <rect x="5" y="9" width="10" height="8" rx="2" />
                    <path d="M7 9V7a3 3 0 0 1 6 0v2" />
                  </svg>
                ) : null}
              </button>
            ))}
          </div>
          {authStatus === "loading" || isAuthenticating ? (
            <div
              className="flex h-[38px] min-w-[6.75rem] items-center justify-center rounded-2xl border border-line bg-elevated px-3 shadow-surface"
              aria-busy="true"
              aria-label={isAuthenticating ? "Signing in" : "Loading account"}
            >
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-line-strong border-t-primary" />
            </div>
          ) : !user ? (
            <button
              type="button"
              onClick={onLogin}
              disabled={isAuthenticating}
              className="focus-ring rounded-xl border border-line bg-elevated px-3 py-2 text-[12.6px] font-bold text-primary shadow-surface transition hover:bg-subtle disabled:cursor-wait disabled:opacity-60"
            >
              {isAuthenticating ? "Opening…" : "Log in"}
            </button>
          ) : null}
          {authStatus !== "loading" && !isAuthenticating ? (
            <AccountMenu theme={theme} user={user} onToggleTheme={onToggleTheme} onLogout={onLogout} />
          ) : null}
        </div>
        {authError ? <p className="order-4 col-span-2 text-right text-[11px] font-semibold text-red-700 md:col-start-3 md:col-end-4">{authError}</p> : null}
      </div>
    </section>
  );
}
