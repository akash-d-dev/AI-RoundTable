import { useEffect, useRef } from "react";

export function ToolPickerModal({
  isOpen,
  internetAllowed,
  internetEnabled,
  internetUnavailableReason,
  onClose,
  onRequestLogin,
  onToggleInternet,
}) {
  const closeButtonRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;

    closeButtonRef.current?.focus();
    const closeOnEscape = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/25 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="tool-picker-title"
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="tool-picker-title" className="text-lg font-bold text-ink">Tools</h2>
            <p className="mt-1 text-sm text-slate-500">Select all the tools agents should get access to.</p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close tools"
            className="focus-ring grid h-8 w-8 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <svg viewBox="0 0 20 20" aria-hidden="true" className="h-5 w-5 fill-none stroke-current stroke-[1.8]">
              <path d="m5 5 10 10M15 5 5 15" />
            </svg>
          </button>
        </div>

        <div className={`mt-5 flex items-center justify-between gap-4 rounded-xl border px-4 py-3 ${
          internetAllowed ? "border-slate-200 bg-slate-50" : "border-amber-200 bg-amber-50/60"
        }`}>
          <div>
            <p className="flex items-center gap-1.5 font-semibold text-slate-800">
              Internet access
              {!internetAllowed ? (
                <svg viewBox="0 0 20 20" aria-hidden="true" className="h-3.5 w-3.5 fill-none stroke-amber-700 stroke-2">
                  <rect x="5" y="9" width="10" height="8" rx="2" />
                  <path d="M7 9V7a3 3 0 0 1 6 0v2" />
                </svg>
              ) : null}
            </p>
            {!internetAllowed ? (
              internetUnavailableReason ? (
                <p className="mt-1 text-xs font-semibold text-amber-700">{internetUnavailableReason}</p>
              ) : (
                <button
                  type="button"
                  onClick={onRequestLogin}
                  className="focus-ring mt-1 rounded text-xs font-bold text-amber-700 underline decoration-amber-300 underline-offset-2"
                >
                  Log in to enable
                </button>
              )
            ) : null}
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={internetEnabled}
            aria-disabled={!internetAllowed}
            disabled={!internetAllowed}
            aria-label="Internet access"
            onClick={onToggleInternet}
            className={`focus-ring relative h-7 w-12 rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ${
              internetEnabled ? "bg-mesh" : "bg-slate-300"
            }`}
          >
            <span
              aria-hidden="true"
              className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow-sm transition ${
                internetEnabled ? "left-6" : "left-1"
              }`}
            />
          </button>
        </div>
      </section>
    </div>
  );
}
