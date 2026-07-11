import { useEffect, useMemo, useRef, useState } from "react";
import { MODEL_LIMITS, ROUND_LIMITS } from "../../../../shared/contracts.js";
import { modelProvider, shortModelName } from "./model-labels.js";
import { groupModelsByProvider, providerAccent } from "./model-providers.js";

const MIN_MODELS = MODEL_LIMITS.min;
const MAX_MODELS = MODEL_LIMITS.max;
const MIN_ROUNDS = ROUND_LIMITS.min;
const MAX_ROUNDS = ROUND_LIMITS.max;

// Inline model + round selector that lives inside the composer box.
// Collapsed while reading; expands to removable chips, a provider-grouped
// "Add model" picker, and a rounds stepper.
export function ModelPicker({ models, selectedModels, onToggleModel, rounds, onRoundsChange, isLocked }) {
  const [isOpen, setIsOpen] = useState(false);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [openProviders, setOpenProviders] = useState({});
  const addMenuRef = useRef(null);
  const addButtonRef = useRef(null);

  const groups = useMemo(() => groupModelsByProvider(models, modelProvider), [models]);
  const selected = useMemo(
    () => selectedModels.map((id) => models.find((model) => model.id === id)).filter(Boolean),
    [models, selectedModels],
  );
  const atMax = selectedModels.length >= MAX_MODELS;
  const belowMin = selectedModels.length < MIN_MODELS;

  useEffect(() => {
    if (!isAddOpen) return undefined;
    const close = (event) => {
      if (event.key === "Escape") setIsAddOpen(false);
      if (
        event.type === "pointerdown"
        && !addMenuRef.current?.contains(event.target)
        && !addButtonRef.current?.contains(event.target)
      ) setIsAddOpen(false);
    };
    window.addEventListener("keydown", close);
    window.addEventListener("pointerdown", close);
    return () => {
      window.removeEventListener("keydown", close);
      window.removeEventListener("pointerdown", close);
    };
  }, [isAddOpen]);

  function toggleProvider(provider) {
    setOpenProviders((current) => ({ ...current, [provider]: !current[provider] }));
  }

  function changeRounds(delta) {
    if (isLocked) return;
    onRoundsChange(Math.max(MIN_ROUNDS, Math.min(MAX_ROUNDS, rounds + delta)));
  }

  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="focus-ring flex w-full items-center gap-2.5 border-b border-line px-4 py-2.5 text-left transition hover:bg-subtle"
      >
        <span className="flex">
          {selected.slice(0, 6).map((model, index) => (
            <span
              key={model.id}
              className="h-4 w-4 rounded-full ring-2 ring-elevated"
              style={{ backgroundColor: providerAccent(modelProvider(model)), marginLeft: index === 0 ? 0 : -6 }}
            />
          ))}
        </span>
        <span className="text-[13.5px] font-semibold text-secondary">{selectedModels.length} models</span>
        <span className="text-quaternary">·</span>
        <span className="text-[13.5px] text-secondary">{rounds} rounds</span>
        <ChevronIcon className="ml-auto h-4 w-4 text-tertiary" direction="down" />
      </button>
    );
  }

  return (
    <div className="flex items-start gap-2 border-b border-line px-3 py-2.5">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        {selected.map((model) => (
          <span
            key={model.id}
            className="inline-flex items-center gap-2 rounded-full border border-mesh bg-indigo-50 py-1 pl-3 pr-1.5 text-[14.5px] font-semibold text-mesh dark:bg-indigo-950/50 dark:text-indigo-300"
          >
            <span className="h-[7px] w-[7px] rounded-full" style={{ backgroundColor: providerAccent(modelProvider(model)) }} />
            {shortModelName(model)}
            <button
              type="button"
              disabled={isLocked}
              onClick={() => onToggleModel(model.id)}
              aria-label={`Remove ${shortModelName(model)}`}
              className="focus-ring grid h-5 w-5 place-items-center rounded-full text-mesh transition hover:bg-indigo-100 dark:hover:bg-indigo-900/40 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <svg viewBox="0 0 20 20" aria-hidden="true" className="h-3.5 w-3.5 fill-none stroke-current stroke-2"><path d="M6 6l8 8M14 6l-8 8" /></svg>
            </button>
          </span>
        ))}

        <div className="relative">
          {isAddOpen ? (
            <button
              ref={addButtonRef}
              type="button"
              onClick={() => setIsAddOpen(false)}
              aria-expanded="true"
              aria-haspopup="dialog"
              className="focus-ring inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-elevated px-3 py-1.5 text-[14.5px] font-semibold text-secondary transition hover:bg-subtle"
            >
              <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4 fill-none stroke-current stroke-2"><path d="m5 10 3.5 3.5L15 6" /></svg>
              Done
            </button>
          ) : atMax ? (
            <span className="inline-flex items-center rounded-full bg-subtle px-3 py-1.5 text-[13px] font-semibold text-quaternary">Max 5 models</span>
          ) : (
            <button
              ref={addButtonRef}
              type="button"
              disabled={isLocked}
              onClick={() => setIsAddOpen(true)}
              aria-expanded={false}
              aria-haspopup="dialog"
              className="focus-ring inline-flex items-center gap-1.5 rounded-full border border-dashed border-line-strong px-3 py-1.5 text-[14.5px] font-semibold text-tertiary transition hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-60"
            >
              <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4 fill-none stroke-current stroke-[1.8]"><path d="M10 5v10M5 10h10" /></svg>
              Add model
            </button>
          )}

          {isAddOpen ? (
            <section
              ref={addMenuRef}
              role="dialog"
              aria-label="Add model"
              className="absolute bottom-full left-0 z-30 mb-2 max-h-[340px] w-[min(19rem,calc(100vw-2rem))] overflow-auto rounded-2xl border border-line bg-elevated p-1.5 shadow-menu"
            >
              <p className="px-2.5 pb-1.5 pt-2 text-xs font-bold uppercase tracking-wider text-quaternary">Add from library</p>
              {groups.map(({ provider, models: providerModels }) => {
                const providerSelected = providerModels.filter((model) => selectedModels.includes(model.id)).length;
                const isProviderOpen = openProviders[provider] ?? providerSelected > 0;
                return (
                  <div key={provider}>
                    <button
                      type="button"
                      onClick={() => toggleProvider(provider)}
                      className="focus-ring flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-subtle"
                    >
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: providerAccent(provider) }} />
                      <span className="text-sm font-bold text-primary">{provider}</span>
                      <span className="text-xs font-semibold text-quaternary">
                        {providerSelected > 0 ? `${providerSelected} selected` : `${providerModels.length} models`}
                      </span>
                      <ChevronIcon className="ml-auto h-4 w-4 text-tertiary" direction={isProviderOpen ? "up" : "down"} />
                    </button>
                    {isProviderOpen ? (
                      <div className="mb-1 ml-3 border-l border-line pl-1.5">
                        {providerModels.map((model) => {
                          const active = selectedModels.includes(model.id);
                          const disabled = isLocked || (!active && atMax);
                          return (
                            <button
                              key={model.id}
                              type="button"
                              disabled={disabled}
                              onClick={() => onToggleModel(model.id)}
                              className={`focus-ring flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition ${
                                active ? "font-semibold text-mesh" : "font-medium text-secondary hover:bg-subtle"
                              } disabled:cursor-not-allowed disabled:opacity-40`}
                            >
                              {shortModelName(model)}
                              {active ? (
                                <svg viewBox="0 0 20 20" aria-hidden="true" className="ml-auto h-4 w-4 fill-none stroke-current stroke-2"><path d="m5 10 3.5 3.5L15 6" /></svg>
                              ) : (
                                <span className="ml-auto text-quaternary">{!atMax ? "+" : "max 5"}</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </section>
          ) : null}
        </div>

        {belowMin ? <span className="text-xs font-semibold text-amber-700">Choose at least 2</span> : null}
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        <div className="inline-flex items-center gap-1 rounded-full border border-line bg-surface p-1">
          <span className="px-1.5 text-xs font-semibold text-tertiary">Rounds</span>
          <button
            type="button"
            disabled={isLocked || rounds <= MIN_ROUNDS}
            onClick={() => changeRounds(-1)}
            aria-label="Fewer rounds"
            className="focus-ring grid h-7 w-7 place-items-center rounded-full bg-muted text-lg leading-none text-primary transition hover:bg-line-strong disabled:cursor-not-allowed disabled:opacity-40"
          >
            −
          </button>
          <span className="min-w-[1.25rem] text-center text-sm font-bold text-primary">{rounds}</span>
          <button
            type="button"
            disabled={isLocked || rounds >= MAX_ROUNDS}
            onClick={() => changeRounds(1)}
            aria-label="More rounds"
            className="focus-ring grid h-7 w-7 place-items-center rounded-full bg-muted text-lg leading-none text-primary transition hover:bg-line-strong disabled:cursor-not-allowed disabled:opacity-40"
          >
            +
          </button>
        </div>
        <button
          type="button"
          onClick={() => { setIsOpen(false); setIsAddOpen(false); }}
          aria-label="Collapse selection"
          className="focus-ring grid h-8 w-8 place-items-center rounded-lg text-tertiary transition hover:bg-subtle"
        >
          <ChevronIcon className="h-4 w-4" direction="up" />
        </button>
      </div>
    </div>
  );
}

function ChevronIcon({ className, direction }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className={`fill-none stroke-current stroke-[1.8] ${className ?? ""}`}>
      {direction === "up" ? <path d="m5 12 5-5 5 5" /> : <path d="m5 8 5 5 5-5" />}
    </svg>
  );
}
