import { estimateMeshCalls } from "../../../../shared/contracts.js";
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
  isLocked,
  user,
  authError,
  isAuthenticating,
  onLogin,
  onLogout,
}) {
  const meshCalls = estimateMeshCalls(selectedModels.length, rounds);

  return (
    <section className="sticky top-0 z-20 border-b border-slate-200 bg-paper/95 px-4 py-2.5 backdrop-blur">
      <div className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 md:grid-cols-[auto_minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <h1 className="text-[17px] font-bold tracking-tight text-ink">AI Council</h1>
          <p className="text-[14px] font-medium text-slate-500">Mesh-routed multi-model chat</p>
        </div>

        <div className="order-3 col-span-2 flex flex-wrap items-center justify-center gap-2 text-[14.5px] md:order-none md:col-span-1">
          <span className="font-semibold text-slate-500">Models</span>
          {models.map((model) => {
            const active = selectedModels.includes(model.id);
            return (
              <button
                key={model.id}
                type="button"
                disabled={isLocked}
                onClick={() => onToggleModel(model.id)}
                className={`focus-ring rounded-full border px-3.5 py-[5px] font-semibold transition ${
                  active ? "border-mesh bg-indigo-50 text-mesh" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                } disabled:cursor-not-allowed disabled:opacity-60`}
                title={`${model.label} · ${model.provider}`}
              >
                {shortModelName(model)}
              </button>
            );
          })}

          <label className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-[5px] font-semibold text-slate-600">
            Rounds
            <select
              className="focus-ring rounded bg-transparent text-sm font-bold text-ink"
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

          <span className="rounded-full bg-slate-100 px-3.5 py-[5px] font-bold text-slate-600" title="Estimated Mesh API calls for this chat">
            Mesh hits: {meshCalls}
          </span>

          <details className="relative">
            <summary className="cursor-pointer list-none rounded-full px-2.5 py-[5px] font-semibold text-slate-500 hover:bg-slate-100">+ context</summary>
            <div className="absolute right-0 top-full z-30 mt-2 w-[min(32rem,calc(100vw-2rem))] rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
              <textarea
                className="focus-ring min-h-24 w-full resize-y rounded-xl border border-slate-200 bg-white p-3 text-base text-slate-800"
                disabled={isLocked}
                value={context}
                onChange={(event) => onContextChange(event.target.value)}
                maxLength={16000}
                placeholder="Optional context for all models..."
              />
            </div>
          </details>
        </div>

        <div className="flex items-center justify-self-end gap-2">
          <div className="flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-white p-[5px] text-[14.5px] shadow-sm">
            {["regular", "auditable"].map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => onModeChange(value)}
                className={`focus-ring rounded-xl px-3.5 py-[7px] font-semibold capitalize transition ${
                  mode === value ? "bg-ink text-white" : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {value}
              </button>
            ))}
          </div>
          {user ? (
            <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white py-[5px] pl-2.5 pr-[5px] shadow-sm">
              <span className="max-w-36 truncate text-[13px] font-semibold text-slate-600" title={user.email}>
                {user.displayName ?? user.email}
              </span>
              <button
                type="button"
                onClick={onLogout}
                className="focus-ring rounded-xl px-2.5 py-[7px] text-[13px] font-semibold text-slate-600 transition hover:bg-slate-100"
              >
                Log out
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onLogin}
              disabled={isAuthenticating}
              className="focus-ring rounded-xl border border-slate-200 bg-white px-3.5 py-[9px] text-[14px] font-bold text-ink shadow-sm transition hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"
            >
              {isAuthenticating ? "Opening…" : "Log in"}
            </button>
          )}
        </div>
        {authError ? <p className="order-4 col-span-2 text-right text-xs font-semibold text-red-700 md:col-start-3 md:col-end-4">{authError}</p> : null}
      </div>
    </section>
  );
}
