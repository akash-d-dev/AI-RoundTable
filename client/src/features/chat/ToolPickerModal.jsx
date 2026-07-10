import { useEffect, useRef } from "react";

export function ToolPickerModal({ isOpen, internetEnabled, onClose, onToggleInternet }) {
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

        <div className="mt-5 flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
          <div>
            <p className="font-semibold text-slate-800">Internet access</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={internetEnabled}
            aria-label="Internet access"
            onClick={onToggleInternet}
            className={`focus-ring relative h-7 w-12 rounded-full transition ${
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
