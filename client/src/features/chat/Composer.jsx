import { useLayoutEffect, useRef, useState } from "react";
import { ToolPickerModal } from "./ToolPickerModal.jsx";

const MIN_COMPOSER_HEIGHT = 56;
const MAX_COMPOSER_HEIGHT = 224;

export function Composer({
  value,
  onChange,
  onSubmit,
  onCancel,
  isLocked,
  canCancel,
  error,
  areRoundsCollapsed,
  onToggleRounds,
  internetEnabled,
  onToggleInternet,
}) {
  const textareaRef = useRef(null);
  const toolsButtonRef = useRef(null);
  const [isToolPickerOpen, setIsToolPickerOpen] = useState(false);
  const isEmpty = value.trim().length === 0;
  const controlPosition = isEmpty ? "top-1/2 -translate-y-1/2" : "bottom-3";

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    textarea.style.height = "0px";
    const nextHeight = Math.min(Math.max(textarea.scrollHeight, MIN_COMPOSER_HEIGHT), MAX_COMPOSER_HEIGHT);
    textarea.style.height = `${nextHeight}px`;
    textarea.style.overflowY = textarea.scrollHeight > MAX_COMPOSER_HEIGHT ? "auto" : "hidden";
  }, [value]);

  function closeToolPicker() {
    setIsToolPickerOpen(false);
    requestAnimationFrame(() => toolsButtonRef.current?.focus());
  }

  return (
    <section className="sticky bottom-0 mt-auto shrink-0 px-4 py-4">
      <form className="mx-auto max-w-7xl" onSubmit={onSubmit}>
        <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition focus-within:border-slate-400">
          <div className={canCancel ? "pl-24 pr-44" : "pl-24 pr-28"}>
            <textarea
              ref={textareaRef}
              className={`composer-scrollbar block w-full resize-none border-0 bg-transparent px-5 text-base leading-7 text-slate-900 outline-none ${
                isEmpty ? "py-[14px]" : "py-3"
              }`}
              value={value}
              disabled={isLocked}
              onChange={(event) => onChange(event.target.value)}
              maxLength={2000}
              required
              placeholder="Ask the council..."
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
            />
          </div>
          <button
            ref={toolsButtonRef}
            type="button"
            onClick={() => setIsToolPickerOpen(true)}
            aria-label="Open tools"
            title="Tools"
            className={`focus-ring absolute left-3 grid h-8 w-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:border-slate-300 hover:text-slate-700 ${controlPosition}`}
          >
            <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4 fill-none stroke-current stroke-[1.8]">
              <path d="M10 4v12M4 10h12" />
            </svg>
          </button>
          <button
            type="button"
            onClick={onToggleRounds}
            aria-label={areRoundsCollapsed ? "Expand all rounds" : "Collapse all rounds"}
            aria-pressed={areRoundsCollapsed}
            title={areRoundsCollapsed ? "Expand all rounds" : "Collapse all rounds"}
            className={`focus-ring absolute left-[3.25rem] grid h-8 w-8 place-items-center rounded-lg border transition ${controlPosition} ${
              areRoundsCollapsed
                ? "border-mesh bg-indigo-50 text-mesh"
                : "border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-700"
            }`}
          >
            <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4 fill-none stroke-current stroke-[1.8]">
              {areRoundsCollapsed ? (
                <path d="m6 6 4 4 4-4M6 10l4 4 4-4" />
              ) : (
                <path d="m6 10 4-4 4 4m-8 4 4-4 4 4" />
              )}
            </svg>
          </button>
          <div className={`absolute right-3 flex items-center gap-2 ${controlPosition}`}>
            {canCancel ? (
              <button
                type="button"
                onClick={onCancel}
                className="focus-ring rounded-xl border border-red-200 bg-white px-4 py-2 text-sm font-bold text-red-700 shadow-sm"
              >
                Cancel
              </button>
            ) : null}
            <button
              type="submit"
              disabled={isLocked || value.trim().length === 0}
              className="focus-ring rounded-xl bg-ink px-5 py-2 text-sm font-bold text-white shadow-sm disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              Send
            </button>
          </div>
        </div>
      </form>
      {error ? <p className="mx-auto mt-3 max-w-7xl text-sm font-semibold text-red-700">{error}</p> : null}
      <ToolPickerModal
        isOpen={isToolPickerOpen}
        internetEnabled={internetEnabled}
        onClose={closeToolPicker}
        onToggleInternet={onToggleInternet}
      />
    </section>
  );
}
