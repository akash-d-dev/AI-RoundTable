import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ToolPickerMenu } from "./ToolPickerModal.jsx";
import { ContextWindowTracker } from "./ContextWindowTracker.jsx";
import { ModelPicker } from "./ModelPicker.jsx";

const MIN_COMPOSER_HEIGHT = 56;
const MAX_COMPOSER_HEIGHT = 224;

export function Composer({
  value,
  onChange,
  onSubmit,
  onCancel,
  isLocked,
  isSendDisabled,
  canCancel,
  error,
  errorAction,
  areRoundsCollapsed,
  onToggleRounds,
  // model + round selection now lives in the composer (moved out of TopSettingsBar)
  models,
  selectedModels,
  onToggleModel,
  rounds,
  onRoundsChange,
  internetAllowed,
  internetEnabled,
  internetUnavailableReason,
  onRequestInternetLogin,
  onToggleInternet,
  contextUsage,
  isAuthenticated,
  isCompactingContext,
  onCompactContext,
  onRequestContextLogin,
}) {
  const textareaRef = useRef(null);
  const wasLockedRef = useRef(isLocked);
  const toolsButtonRef = useRef(null);
  const [isToolPickerOpen, setIsToolPickerOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const controlPosition = isExpanded ? "bottom-3" : "top-1/2 -translate-y-1/2";

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    textarea.style.height = "0px";
    const nextHeight = Math.min(Math.max(textarea.scrollHeight, MIN_COMPOSER_HEIGHT), MAX_COMPOSER_HEIGHT);
    textarea.style.height = `${nextHeight}px`;
    textarea.style.overflowY = nextHeight >= MAX_COMPOSER_HEIGHT ? "auto" : "hidden";
    setIsExpanded(nextHeight > MIN_COMPOSER_HEIGHT);
  }, [value]);

  useEffect(() => {
    const wasLocked = wasLockedRef.current;
    wasLockedRef.current = isLocked;
    if (wasLocked && !isLocked) textareaRef.current?.focus();
  }, [isLocked]);

  function closeToolPicker() {
    setIsToolPickerOpen(false);
    requestAnimationFrame(() => toolsButtonRef.current?.focus());
  }

  return (
    <section className="sticky bottom-0 z-30 mt-auto shrink-0 px-4 py-4">
      <form className="relative mx-auto max-w-7xl" onSubmit={onSubmit}>
        <div className="rounded-2xl border border-line bg-elevated shadow-surface transition focus-within:border-line-strong">
          <ModelPicker
            models={models}
            selectedModels={selectedModels}
            onToggleModel={onToggleModel}
            rounds={rounds}
            onRoundsChange={onRoundsChange}
            isLocked={isLocked}
          />
          <div className="relative">
            <div className={canCancel ? "pl-24 pr-40" : "pl-24 pr-28"}>
              <textarea
                ref={textareaRef}
                rows={1}
                className="composer-scrollbar block w-full resize-none border-0 bg-transparent px-5 py-[14px] text-base leading-7 text-primary outline-none placeholder:text-quaternary"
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
              onClick={() => setIsToolPickerOpen((isOpen) => !isOpen)}
              aria-expanded={isToolPickerOpen}
              aria-haspopup="dialog"
              aria-label="Open tools"
              title="Tools"
              className={`focus-ring absolute left-3 grid h-8 w-8 place-items-center rounded-lg border border-line bg-elevated text-tertiary transition hover:border-line-strong hover:text-secondary ${controlPosition}`}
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
                  ? "border-mesh bg-indigo-50 text-mesh dark:bg-indigo-950/50 dark:text-indigo-300"
                  : "border-line bg-elevated text-tertiary hover:border-line-strong hover:text-secondary"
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
              <ContextWindowTracker
                usage={contextUsage}
                isLocked={isLocked}
                isAuthenticated={isAuthenticated}
                isCompacting={isCompactingContext}
                onCompact={onCompactContext}
                onLogin={onRequestContextLogin}
              />
              {canCancel ? (
                <button
                  type="button"
                  onClick={onCancel}
                  aria-label="Stop"
                  title="Stop"
                  className="focus-ring grid h-8 w-8 place-items-center rounded-lg border border-red-200 bg-elevated text-red-700 transition hover:border-red-300 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
                >
                  <svg viewBox="0 0 20 20" aria-hidden="true" className="h-3.5 w-3.5 fill-current">
                    <rect x="5" y="5" width="10" height="10" rx="1.5" />
                  </svg>
                </button>
              ) : null}
              <button
                type="submit"
                disabled={isLocked || isSendDisabled || value.trim().length === 0}
                aria-label="Send"
                title="Send"
                className="focus-ring grid h-8 w-8 place-items-center rounded-lg bg-strong text-on-strong shadow-surface transition hover:bg-strong-hover disabled:cursor-not-allowed disabled:bg-muted disabled:text-quaternary disabled:shadow-none"
              >
                <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4 fill-none stroke-current stroke-[1.8]">
                  <path d="M10 15V5M6 9l4-4 4 4" />
                </svg>
              </button>
            </div>
          </div>
        </div>
        <ToolPickerMenu
          isOpen={isToolPickerOpen}
          internetAllowed={internetAllowed}
          internetEnabled={internetEnabled}
          internetUnavailableReason={internetUnavailableReason}
          onClose={closeToolPicker}
          onRequestLogin={onRequestInternetLogin}
          onToggleInternet={onToggleInternet}
          triggerRef={toolsButtonRef}
        />
      </form>
      {error ? (
        <div className="mx-auto mt-3 flex max-w-7xl items-center gap-3 text-sm font-semibold text-red-700 dark:text-red-400">
          <p>{error}</p>
          {errorAction ? (
            <button
              type="button"
              onClick={errorAction.onClick}
              className="focus-ring shrink-0 rounded-lg border border-red-200 bg-elevated px-2.5 py-1 text-xs font-bold text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
            >
              {errorAction.label}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
