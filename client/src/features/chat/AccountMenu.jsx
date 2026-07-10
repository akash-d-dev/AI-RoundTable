import { useEffect, useRef, useState } from "react";

export function AccountMenu({ theme, user, onToggleTheme, onLogout }) {
  const [isOpen, setIsOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const label = user?.displayName ?? user?.email ?? "Account";

  useEffect(() => {
    setAvatarFailed(false);
  }, [user?.avatarUrl]);

  useEffect(() => {
    if (!isOpen) return undefined;

    const closeAndFocus = () => {
      setIsOpen(false);
      requestAnimationFrame(() => triggerRef.current?.focus());
    };
    const handlePointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) closeAndFocus();
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") closeAndFocus();
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  function closeMenu() {
    setIsOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label={user ? `Open account menu for ${label}` : "Open appearance menu"}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        onClick={() => setIsOpen((current) => !current)}
        className={`focus-ring flex h-[42px] items-center rounded-2xl border border-line bg-elevated text-secondary shadow-surface transition hover:bg-subtle ${
          user ? "gap-2 px-2.5" : "w-[42px] justify-center"
        }`}
      >
        {user ? (
          <>
            <Avatar user={user} failed={avatarFailed} onError={() => setAvatarFailed(true)} />
            <span className="hidden max-w-32 truncate text-[13px] font-semibold sm:block" title={user.email}>
              {label}
            </span>
            <ChevronIcon isOpen={isOpen} />
          </>
        ) : (
          <MenuIcon />
        )}
      </button>

      {isOpen ? (
        <div
          role="menu"
          aria-label={user ? "Account menu" : "Appearance menu"}
          className="absolute right-0 top-full z-40 mt-2 w-56 rounded-2xl border border-line bg-elevated p-1.5 text-sm shadow-menu"
        >
          {user ? (
            <div className="border-b border-line px-3 py-2.5 sm:hidden">
              <p className="truncate font-semibold text-primary">{label}</p>
              <p className="mt-0.5 truncate text-xs text-tertiary">{user.email}</p>
            </div>
          ) : null}
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={theme === "dark"}
            onClick={onToggleTheme}
            className="focus-ring flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left font-semibold text-secondary hover:bg-subtle"
          >
            <span className="flex items-center gap-2.5">
              {theme === "dark" ? <MoonIcon /> : <SunIcon />}
              Dark mode
            </span>
            <span
              aria-hidden="true"
              className={`relative h-5 w-9 rounded-full transition ${theme === "dark" ? "bg-mesh" : "bg-muted"}`}
            >
              <span
                className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition ${theme === "dark" ? "left-[18px]" : "left-0.5"}`}
              />
            </span>
          </button>
          {user ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                closeMenu();
                onLogout();
              }}
              className="focus-ring mt-1 flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left font-semibold text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
            >
              <LogoutIcon />
              Log out
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Avatar({ user, failed, onError }) {
  const initials = (user.displayName ?? user.email ?? "A")
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();

  if (user.avatarUrl && !failed) {
    return <img src={user.avatarUrl} alt="" className="h-7 w-7 rounded-full object-cover" onError={onError} />;
  }

  return (
    <span aria-hidden="true" className="grid h-7 w-7 place-items-center rounded-full bg-muted text-[11px] font-bold text-secondary">
      {initials}
    </span>
  );
}

function MenuIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className="h-5 w-5 fill-none stroke-current stroke-[1.8]">
      <path d="M4 6h12M4 10h12M4 14h12" />
    </svg>
  );
}

function ChevronIcon({ isOpen }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className={`h-4 w-4 fill-none stroke-current stroke-2 transition ${isOpen ? "rotate-180" : ""}`}>
      <path d="m6 8 4 4 4-4" />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4 fill-none stroke-current stroke-[1.6]">
      <circle cx="10" cy="10" r="3" />
      <path d="M10 2v2M10 16v2M2 10h2M16 10h2M4.3 4.3l1.4 1.4M14.3 14.3l1.4 1.4M15.7 4.3l-1.4 1.4M5.7 14.3l-1.4 1.4" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4 fill-none stroke-current stroke-[1.6]">
      <path d="M16 12.8A7 7 0 0 1 7.2 4a6 6 0 1 0 8.8 8.8Z" />
    </svg>
  );
}

function LogoutIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4 fill-none stroke-current stroke-[1.8]">
      <path d="M8 4H4v12h4M12 7l3 3-3 3M7 10h8" />
    </svg>
  );
}
