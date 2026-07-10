import { useEffect, useRef, useState } from "react";

const RUNNING_STATUSES = new Set(["queued", "running"]);

export function ConversationSidebar({
  activeConversationId,
  history,
  isDrawerOpen,
  mode,
  onCloseDrawer,
  onDelete,
  onLoadMore,
  onNewChat,
  onSelect,
}) {
  const drawerRef = useRef(null);
  const drawerCloseRef = useRef(null);
  const deleteDialogRef = useRef(null);
  const deleteCancelRef = useRef(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const deleteTargetRef = useRef(deleteTarget);
  deleteTargetRef.current = deleteTarget;

  useEffect(() => {
    if (!isDrawerOpen) return undefined;
    const previouslyFocused = document.activeElement;
    drawerCloseRef.current?.focus();

    const handleKeyDown = (event) => {
      if (deleteTargetRef.current) return;
      if (event.key === "Escape") {
        onCloseDrawer();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = drawerRef.current?.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [isDrawerOpen, onCloseDrawer]);

  useEffect(() => {
    if (!deleteTarget) return undefined;
    deleteCancelRef.current?.focus();
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setDeleteTarget(null);
        setDeleteError("");
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = deleteDialogRef.current?.querySelectorAll("button:not([disabled])");
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [deleteTarget]);

  async function confirmDelete() {
    if (!deleteTarget) return;
    setIsDeleting(true);
    setDeleteError("");
    try {
      await onDelete(deleteTarget.id);
      setDeleteTarget(null);
    } catch (error) {
      setDeleteError(error.message);
    } finally {
      setIsDeleting(false);
    }
  }

  const content = (
    <SidebarContent
      activeConversationId={activeConversationId}
      history={history}
      mode={mode}
      onDeleteRequest={setDeleteTarget}
      onLoadMore={onLoadMore}
      onNewChat={onNewChat}
      onSelect={onSelect}
    />
  );

  return (
    <>
      <aside className="sticky top-[72px] hidden h-[calc(100vh-72px)] w-[264px] shrink-0 flex-col border-r border-slate-200 bg-white/80 lg:flex">
        {content}
      </aside>

      {isDrawerOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Close chat history"
            className="absolute inset-0 bg-slate-950/30"
            onClick={onCloseDrawer}
          />
          <aside
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Chat history"
            className="relative flex h-full w-[min(320px,85vw)] flex-col border-r border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <p className="font-bold text-ink">Chat history</p>
              <button
                ref={drawerCloseRef}
                type="button"
                onClick={onCloseDrawer}
                aria-label="Close chat history"
                className="focus-ring grid h-9 w-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <CloseIcon />
              </button>
            </div>
            {content}
          </aside>
        </div>
      ) : null}

      {deleteTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/30 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isDeleting) {
              setDeleteTarget(null);
              setDeleteError("");
            }
          }}
        >
          <section
            ref={deleteDialogRef}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-chat-title"
            aria-describedby="delete-chat-description"
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
          >
            <h2 id="delete-chat-title" className="text-lg font-bold text-ink">Delete chat?</h2>
            <p id="delete-chat-description" className="mt-2 text-sm leading-6 text-slate-600">
              This permanently removes “{deleteTarget.title}”.
            </p>
            {deleteError ? <p className="mt-2 text-sm font-semibold text-red-700">{deleteError}</p> : null}
            <div className="mt-5 flex justify-end gap-2">
              <button
                ref={deleteCancelRef}
                type="button"
                disabled={isDeleting}
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteError("");
                }}
                className="focus-ring rounded-xl px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={confirmDelete}
                className="focus-ring rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-60"
              >
                {isDeleting ? "Deleting…" : "Delete"}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
}

function SidebarContent({ activeConversationId, history, mode, onDeleteRequest, onLoadMore, onNewChat, onSelect }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col p-3">
      <button
        type="button"
        onClick={onNewChat}
        className="focus-ring flex w-full items-center justify-center gap-2 rounded-xl bg-ink px-4 py-2.5 text-sm font-bold text-white shadow-sm"
      >
        <PlusIcon />
        New chat
      </button>

      <div className="mt-4 flex items-center justify-between px-2">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{mode} chats</p>
        {history.isLoading && history.hasLoaded ? <span className="text-[11px] text-slate-400">Updating…</span> : null}
      </div>

      <nav aria-label={`${mode} conversation history`} className="mt-2 min-h-0 flex-1 overflow-y-auto">
        {history.isLoading && !history.hasLoaded ? (
          <div className="space-y-2 p-1" aria-label="Loading conversations">
            {[0, 1, 2].map((key) => <div key={key} className="h-16 animate-pulse rounded-xl bg-slate-100" />)}
          </div>
        ) : null}

        {!history.isLoading && history.hasLoaded && !history.items.length ? (
          <p className="px-3 py-8 text-center text-sm leading-6 text-slate-500">No {mode} chats yet.</p>
        ) : null}

        <div className="space-y-1">
          {history.items.map((item) => {
            const isActive = item.id === activeConversationId;
            const isRunning = RUNNING_STATUSES.has(item.latestStatus);
            return (
              <div
                key={item.id}
                className={`group flex items-start rounded-xl transition ${isActive ? "bg-indigo-50" : "hover:bg-slate-100"}`}
              >
                <button
                  type="button"
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => onSelect(item.id)}
                  className="focus-ring min-w-0 flex-1 rounded-xl px-3 py-2.5 text-left"
                >
                  <span className={`block truncate text-sm font-semibold ${isActive ? "text-mesh" : "text-slate-700"}`}>
                    {item.title}
                  </span>
                  <span className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-400">
                    {isRunning ? <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500" /> : null}
                    <span>{formatRelativeTime(item.updatedAt)}</span>
                    <span>·</span>
                    <span>{item.exchangeCount} {item.exchangeCount === 1 ? "message" : "messages"}</span>
                  </span>
                </button>
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => onDeleteRequest(item)}
                  aria-label={`Delete ${item.title}`}
                  title={isRunning ? "Cancel the running chat before deleting it" : "Delete chat"}
                  className="focus-ring mr-1 mt-2 grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 opacity-0 transition hover:bg-white hover:text-red-600 focus:opacity-100 disabled:cursor-not-allowed disabled:opacity-20 group-hover:opacity-100"
                >
                  <MoreIcon />
                </button>
              </div>
            );
          })}
        </div>

        {history.nextCursor ? (
          <button
            type="button"
            disabled={history.isLoading}
            onClick={onLoadMore}
            className="focus-ring mt-3 w-full rounded-xl px-3 py-2 text-sm font-semibold text-slate-500 hover:bg-slate-100 disabled:opacity-50"
          >
            {history.isLoading ? "Loading…" : "Load more"}
          </button>
        ) : null}
        {history.error ? <p className="px-3 py-3 text-xs font-semibold text-red-700">{history.error}</p> : null}
      </nav>
    </div>
  );
}

export function formatRelativeTime(value, now = Date.now()) {
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return "Recently";
  const seconds = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (seconds < 60) return "Just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function PlusIcon() {
  return <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4 fill-none stroke-current stroke-2"><path d="M10 4v12M4 10h12" /></svg>;
}

function CloseIcon() {
  return <svg viewBox="0 0 20 20" aria-hidden="true" className="h-5 w-5 fill-none stroke-current stroke-[1.8]"><path d="m5 5 10 10M15 5 5 15" /></svg>;
}

function MoreIcon() {
  return <svg viewBox="0 0 20 20" aria-hidden="true" className="h-5 w-5 fill-current"><circle cx="5" cy="10" r="1.4" /><circle cx="10" cy="10" r="1.4" /><circle cx="15" cy="10" r="1.4" /></svg>;
}
