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
}) {
  const meshCalls = estimateMeshCalls(selectedModels.length, rounds);

  return (
    <section className="sticky top-0 z-20 border-b border-slate-200 bg-paper/95 px-3 py-2 backdrop-blur">
      <div className="mx-auto max-w-3xl">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-sm font-bold tracking-tight text-ink">AI Council</h1>
            <p className="text-[11px] font-medium text-slate-500">Mesh-routed multi-model chat</p>
          </div>

          <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 text-xs shadow-sm">
            {["regular", "auditable"].map((value) => (
              <button
                key={value}
                type="button"
                disabled={isLocked}
                onClick={() => onModeChange(value)}
                className={`focus-ring rounded-lg px-2.5 py-1 font-semibold capitalize transition ${
                  mode === value ? "bg-ink text-white" : "text-slate-600 hover:bg-slate-100"
                } disabled:cursor-not-allowed disabled:opacity-60`}
              >
                {value}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-slate-500">Models</span>
          {models.map((model) => {
            const active = selectedModels.includes(model.id);
            return (
              <button
                key={model.id}
                type="button"
                disabled={isLocked}
                onClick={() => onToggleModel(model.id)}
                className={`focus-ring rounded-full border px-2.5 py-1 font-semibold transition ${
                  active ? "border-mesh bg-indigo-50 text-mesh" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                } disabled:cursor-not-allowed disabled:opacity-60`}
                title={`${model.label} · ${model.provider}`}
              >
                {shortModelName(model)}
              </button>
            );
          })}

          <label className="ml-auto flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-600">
            Rounds
            <select
              className="focus-ring rounded bg-transparent text-xs font-bold text-ink"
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

          <span className="rounded-full bg-slate-100 px-2.5 py-1 font-bold text-slate-600">Mesh {meshCalls}</span>
        </div>

        <details className="mt-2 text-xs">
          <summary className="cursor-pointer font-semibold text-slate-500">+ context</summary>
          <textarea
            className="focus-ring mt-2 min-h-20 w-full resize-y rounded-xl border border-slate-200 bg-white p-2 text-sm text-slate-800"
            disabled={isLocked}
            value={context}
            onChange={(event) => onContextChange(event.target.value)}
            maxLength={16000}
            placeholder="Optional context for all models..."
          />
        </details>
      </div>
    </section>
  );
}
