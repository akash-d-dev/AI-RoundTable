import { useEffect, useRef } from "react";

export function ToolPickerMenu({
  isOpen,
  internetAllowed,
  internetEnabled,
  internetUnavailableReason,
  onClose,
  onRequestLogin,
  onToggleInternet,
  triggerRef,
}) {
  const menuRef = useRef(null);
  const internetToggleRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;

    internetToggleRef.current?.focus();
    const closeMenu = (event) => {
      if (event.key === "Escape") onClose();
      if (
        event.type === "pointerdown"
        && !menuRef.current?.contains(event.target)
        && !triggerRef.current?.contains(event.target)
      ) onClose();
    };
    window.addEventListener("keydown", closeMenu);
    window.addEventListener("pointerdown", closeMenu);
    return () => {
      window.removeEventListener("keydown", closeMenu);
      window.removeEventListener("pointerdown", closeMenu);
    };
  }, [isOpen, onClose, triggerRef]);

  if (!isOpen) return null;

  return (
    <section
      ref={menuRef}
      role="dialog"
      aria-modal="false"
      aria-labelledby="tool-picker-title"
      className="absolute bottom-full left-0 z-30 mb-3 w-[min(20rem,calc(100vw-2rem))] rounded-2xl border border-line bg-elevated p-3 shadow-menu"
    >
      <h2 id="tool-picker-title" className="px-2 pb-2 text-xs font-bold uppercase tracking-wider text-quaternary">Tools</h2>
      <div className={`flex items-center justify-between gap-4 rounded-xl px-3 py-2.5 ${
        internetAllowed ? "hover:bg-subtle" : "bg-amber-50/60 dark:bg-amber-950/30"
      }`}>
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold text-secondary">
            <GlobeIcon />
            Internet access
            {!internetAllowed ? <LockIcon /> : null}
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
          ref={internetToggleRef}
          type="button"
          role="switch"
          aria-checked={internetEnabled}
          aria-disabled={!internetAllowed}
          disabled={!internetAllowed}
          aria-label="Internet access"
          onClick={onToggleInternet}
          className={`focus-ring relative h-7 w-12 rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ${
            internetEnabled ? "bg-mesh" : "bg-muted"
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
  );
}

function GlobeIcon() {
  return <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4 fill-none stroke-current stroke-[1.8]"><circle cx="10" cy="10" r="7" /><path d="M3 10h14M10 3c2 2 2 12 0 14M10 3c-2 2-2 12 0 14" /></svg>;
}

function LockIcon() {
  return <svg viewBox="0 0 20 20" aria-hidden="true" className="h-3.5 w-3.5 fill-none stroke-amber-700 stroke-2"><rect x="5" y="9" width="10" height="8" rx="2" /><path d="M7 9V7a3 3 0 0 1 6 0v2" /></svg>;
}
