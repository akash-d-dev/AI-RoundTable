import { estimateMeshCalls } from "../../../../shared/contracts.js";
import { AccountMenu } from "./AccountMenu.jsx";
import { shortModelName } from "./model-labels.js";

export function TopSettingsBar({
  mode,
  onModeChange,
  models,
  selectedModels,
  onToggleModel,
  rounds,
  onRoundsChange,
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
    <section className="sticky top-0 z-20 border-b border-line bg-canvas/95 px-4 py-2.5 backdrop-blur">
      <div className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 md:grid-cols-[auto_minmax(0,1fr)_auto]">
        <div className="col-span-2 min-w-0 md:col-span-1">
          <h1 className="text-[17px] font-bold tracking-tight text-primary">AI Council</h1>
          <p className="text-[14px] font-medium text-tertiary">Mesh-routed multi-model chat</p>
        </div>

        <div className="order-3 col-span-2 flex flex-wrap items-center justify-center gap-2 text-[14.5px] md:order-none md:col-span-1">
          <span className="font-semibold text-tertiary">Models</span>
          {models.map((model) => {
            const active = selectedModels.includes(model.id);
            return (
              <button
                key={model.id}
                type="button"
                disabled={isLocked}
                onClick={() => onToggleModel(model.id)}
                className={`focus-ring rounded-full border px-3.5 py-[5px] font-semibold transition ${
                  active ? "border-mesh bg-indigo-50 text-mesh dark:bg-indigo-950/50 dark:text-indigo-300" : "border-line bg-elevated text-secondary hover:bg-subtle"
                } disabled:cursor-not-allowed disabled:opacity-60`}
                title={`${model.label} · ${model.provider}`}
              >
                {shortModelName(model)}
              </button>
            );
          })}

          <label className="flex items-center gap-1.5 rounded-full border border-line bg-elevated px-3.5 py-[5px] font-semibold text-secondary">
            Rounds
            <select
              className="focus-ring rounded bg-transparent text-sm font-bold text-primary"
              disabled={isLocked}
              value={rounds}
              onChange={(event) => onRoundsChange(Number(event.target.value))}
            >
              {Array.from({ length: 10 }, (_, index) => index + 1).map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>

          <span className="rounded-full bg-subtle px-3.5 py-[5px] font-bold text-secondary" title="Estimated Mesh API calls for this chat">
            Mesh hits: {meshCalls}
          </span>

          {executionMode === "compare-demo" ? (
            <span
              className="rounded-full border border-amber-300 bg-amber-50 px-3 py-[5px] text-xs font-bold text-amber-800"
              title="Diagnostic mode uses real Mesh Compare calls that may still be billed"
            >
              Compare demo · billable
            </span>
          ) : null}

          {quota ? (
            <span className="rounded-full bg-amber-50 px-3 py-[5px] text-xs font-bold text-amber-700">
              {quota.remaining}/{quota.limit} free hits left
            </span>
          ) : null}

          <details className="relative">
            <summary
              aria-busy={isContextSaving}
              className="flex cursor-pointer list-none items-center gap-1.5 rounded-full px-2.5 py-[5px] font-semibold text-tertiary hover:bg-subtle"
            >
              {isContextSaving ? <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-line-strong border-t-secondary" /> : null}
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

        <div className="order-2 col-span-2 flex w-full items-center justify-between gap-2 md:order-none md:col-span-1 md:w-auto md:justify-self-end">
          {user ? (
            <button
              type="button"
              onClick={onOpenHistory}
              aria-label="Open chat history"
              className="focus-ring grid h-10 w-10 place-items-center rounded-xl border border-line bg-elevated text-secondary shadow-surface lg:hidden"
            >
              <svg viewBox="0 0 20 20" aria-hidden="true" className="h-5 w-5 fill-none stroke-current stroke-[1.8]">
                <path d="M4 5h12M4 10h12M4 15h12" />
              </svg>
            </button>
          ) : null}
          <div className="flex items-center gap-1.5 rounded-2xl border border-line bg-elevated p-[5px] text-[14.5px] shadow-surface">
            {["regular", "auditable"].map((value) => (
              <button
                key={value}
                type="button"
                disabled={value === "auditable" && accessStatus === "loading"}
                onClick={() => onModeChange(value)}
                className={`focus-ring rounded-xl px-3.5 py-[7px] font-semibold capitalize transition ${
                  mode === value ? "bg-strong text-on-strong" : "text-secondary hover:bg-subtle"
                } disabled:cursor-wait disabled:opacity-50`}
              >
                {value}
                {value === "auditable" && accessStatus !== "loading" && !isAuditableAllowed ? (
                  <svg viewBox="0 0 20 20" aria-hidden="true" className="ml-1 inline h-3.5 w-3.5 fill-none stroke-current stroke-2">
                    <rect x="5" y="9" width="10" height="8" rx="2" />
                    <path d="M7 9V7a3 3 0 0 1 6 0v2" />
                  </svg>
                ) : null}
              </button>
            ))}
          </div>
          {authStatus === "loading" || isAuthenticating ? (
            <div
              className="flex h-[42px] min-w-[7.5rem] items-center justify-center rounded-2xl border border-line bg-elevated px-3 shadow-surface"
              aria-busy="true"
              aria-label={isAuthenticating ? "Signing in" : "Loading account"}
            >
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-line-strong border-t-primary" />
            </div>
          ) : !user ? (
            <button
              type="button"
              onClick={onLogin}
              disabled={isAuthenticating}
              className="focus-ring rounded-xl border border-line bg-elevated px-3.5 py-[9px] text-[14px] font-bold text-primary shadow-surface transition hover:bg-subtle disabled:cursor-wait disabled:opacity-60"
            >
              {isAuthenticating ? "Opening…" : "Log in"}
            </button>
          ) : null}
          {authStatus !== "loading" && !isAuthenticating ? (
            <AccountMenu theme={theme} user={user} onToggleTheme={onToggleTheme} onLogout={onLogout} />
          ) : null}
        </div>
        {authError ? <p className="order-4 col-span-2 text-right text-xs font-semibold text-red-700 md:col-start-3 md:col-end-4">{authError}</p> : null}
      </div>
    </section>
  );
}
