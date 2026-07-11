import { useEffect, useRef, useState } from "react";
import { ShareConversationDialog } from "./ShareConversationDialog.jsx";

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
  onRename,
  onSelect,
}) {
  const drawerRef = useRef(null);
  const drawerCloseRef = useRef(null);
  const deleteDialogRef = useRef(null);
  const deleteCancelRef = useRef(null);
  const renameDialogRef = useRef(null);
  const renameInputRef = useRef(null);
  const renameCancelRef = useRef(null);
  const [shareTarget, setShareTarget] = useState(null);
  const [actionTarget, setActionTarget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [renameTarget, setRenameTarget] = useState(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameError, setRenameError] = useState("");
  const deleteTargetRef = useRef(deleteTarget);
  const actionTargetRef = useRef(actionTarget);
  const renameTargetRef = useRef(renameTarget);
  const shareTargetRef = useRef(shareTarget);
  deleteTargetRef.current = deleteTarget;
  actionTargetRef.current = actionTarget;
  renameTargetRef.current = renameTarget;
  shareTargetRef.current = shareTarget;

  useEffect(() => {
    if (!isDrawerOpen) return undefined;
    const previouslyFocused = document.activeElement;
    drawerCloseRef.current?.focus();

    const handleKeyDown = (event) => {
      if (deleteTargetRef.current || renameTargetRef.current || shareTargetRef.current) return;
      if (event.key === "Escape") {
        if (actionTargetRef.current) {
          setActionTarget(null);
          return;
        }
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
    if (!actionTarget) return undefined;
    const closeMenu = (event) => {
      if (event.type === "keydown" && event.key === "Escape") {
        setActionTarget(null);
        return;
      }
      if (event.type === "pointerdown" && !event.target.closest("[data-chat-actions]")) {
        setActionTarget(null);
      }
    };
    window.addEventListener("keydown", closeMenu);
    window.addEventListener("pointerdown", closeMenu);
    return () => {
      window.removeEventListener("keydown", closeMenu);
      window.removeEventListener("pointerdown", closeMenu);
    };
  }, [actionTarget]);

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

  useEffect(() => {
    if (!renameTarget) return undefined;
    renameInputRef.current?.focus();
    renameInputRef.current?.select();
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !isRenaming) {
        setRenameTarget(null);
        setRenameError("");
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = renameDialogRef.current?.querySelectorAll(
        'button:not([disabled]), input:not([disabled])',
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
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isRenaming, renameTarget]);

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

  async function saveRename(event) {
    event.preventDefault();
    const title = renameTitle.trim();
    if (!title) {
      setRenameError("Enter a chat name.");
      return;
    }
    if (title.length > 100) {
      setRenameError("Chat names can be at most 100 characters.");
      return;
    }
    setIsRenaming(true);
    setRenameError("");
    try {
      await onRename(renameTarget.id, title);
      setRenameTarget(null);
    } catch (error) {
      setRenameError(error.message);
    } finally {
      setIsRenaming(false);
    }
  }

  function openRename(target) {
    setActionTarget(null);
    setRenameTarget(target);
    setRenameTitle(target.title);
    setRenameError("");
  }

  function openDelete(target) {
    setActionTarget(null);
    setDeleteTarget(target);
    setDeleteError("");
  }

  function openShare(target) {
    setActionTarget(null);
    setShareTarget(target);
  }

  const content = (
    <SidebarContent
      activeConversationId={activeConversationId}
      history={history}
      mode={mode}
      actionTarget={actionTarget}
      onActionMenuChange={setActionTarget}
      onDeleteRequest={openDelete}
      onLoadMore={onLoadMore}
      onNewChat={() => {
        setActionTarget(null);
        onNewChat();
      }}
      onRenameRequest={openRename}
      onShareRequest={openShare}
      onSelect={(id) => {
        setActionTarget(null);
        onSelect(id);
      }}
    />
  );

  return (
    <>
      <aside className="conversation-sidebar sticky top-[72px] hidden h-[calc(100vh-72px)] w-[264px] shrink-0 flex-col border-r border-line bg-surface/80 lg:flex">
        {content}
      </aside>

      {isDrawerOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Close chat history"
            className="absolute inset-0 bg-black/45"
            onClick={() => {
              setActionTarget(null);
              onCloseDrawer();
            }}
          />
          <aside
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Chat history"
            className="conversation-sidebar relative flex h-full w-[min(320px,85vw)] flex-col border-r border-line bg-surface shadow-menu"
          >
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <p className="font-bold text-primary">Chat history</p>
              <button
                ref={drawerCloseRef}
                type="button"
                onClick={() => {
                  setActionTarget(null);
                  onCloseDrawer();
                }}
                aria-label="Close chat history"
                className="focus-ring grid h-9 w-9 place-items-center rounded-lg text-tertiary hover:bg-subtle"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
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
            className="w-full max-w-sm rounded-2xl border border-line bg-elevated p-5 shadow-menu"
          >
            <h2 id="delete-chat-title" className="text-lg font-bold text-primary">Delete chat?</h2>
            <p id="delete-chat-description" className="mt-2 text-sm leading-6 text-tertiary">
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
                className="focus-ring rounded-xl px-4 py-2 text-sm font-semibold text-secondary hover:bg-subtle"
              >
                No
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={confirmDelete}
                className="focus-ring rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-60"
              >
                {isDeleting ? "Deleting…" : "Yes"}
              </button>
            </div>
          </section>
        </div>
      ) : null}

      {renameTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isRenaming) {
              setRenameTarget(null);
              setRenameError("");
            }
          }}
        >
          <form
            ref={renameDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="rename-chat-title"
            onSubmit={saveRename}
            className="w-full max-w-sm rounded-2xl border border-line bg-elevated p-5 shadow-menu"
          >
            <h2 id="rename-chat-title" className="text-lg font-bold text-primary">Rename chat</h2>
            <label htmlFor="rename-chat-input" className="mt-4 block text-sm font-semibold text-secondary">Chat name</label>
            <input
              ref={renameInputRef}
              id="rename-chat-input"
              value={renameTitle}
              maxLength={100}
              disabled={isRenaming}
              onChange={(event) => {
                setRenameTitle(event.target.value);
                setRenameError("");
              }}
              className="focus-ring mt-1 w-full rounded-xl border border-line-strong bg-surface px-3 py-2 text-sm text-primary disabled:bg-muted"
            />
            {renameError ? <p className="mt-2 text-sm font-semibold text-red-700">{renameError}</p> : null}
            <div className="mt-5 flex justify-end gap-2">
              <button
                ref={renameCancelRef}
                type="button"
                disabled={isRenaming}
                onClick={() => {
                  setRenameTarget(null);
                  setRenameError("");
                }}
                className="focus-ring rounded-xl px-4 py-2 text-sm font-semibold text-secondary hover:bg-subtle"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isRenaming}
                className="focus-ring rounded-xl bg-strong px-4 py-2 text-sm font-bold text-on-strong disabled:opacity-60"
              >
                {isRenaming ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {shareTarget ? <ShareConversationDialog conversation={shareTarget} onClose={() => setShareTarget(null)} /> : null}
    </>
  );
}

function SidebarContent({ activeConversationId, actionTarget, history, mode, onActionMenuChange, onDeleteRequest, onLoadMore, onNewChat, onRenameRequest, onShareRequest, onSelect }) {
  return (
    <div className="conversation-sidebar-content flex min-h-0 flex-1 flex-col p-3">
      <button
        type="button"
        onClick={onNewChat}
        className="focus-ring flex w-full items-center justify-center gap-2 rounded-xl bg-strong px-4 py-2.5 text-sm font-bold text-on-strong shadow-surface"
      >
        <PlusIcon />
        New chat
      </button>

      <div className="mt-4 flex items-center justify-between px-2">
        <p className="text-[11px] font-bold uppercase tracking-wider text-quaternary">{mode} chats</p>
        {history.isLoading && history.hasLoaded ? <span className="text-[11px] text-quaternary">Updating…</span> : null}
      </div>

      <nav aria-label={`${mode} conversation history`} className="mt-2 min-h-0 flex-1 overflow-y-auto">
        {history.isLoading && !history.hasLoaded ? (
          <div className="space-y-2 p-1" aria-label="Loading conversations">
            {[0, 1, 2].map((key) => <div key={key} className="h-16 animate-pulse rounded-xl bg-subtle" />)}
          </div>
        ) : null}

        {!history.isLoading && history.hasLoaded && !history.items.length ? (
          <p className="px-3 py-8 text-center text-sm leading-6 text-tertiary">No {mode} chats yet.</p>
        ) : null}

        <div className="space-y-1">
          {history.items.map((item) => {
            const isActive = item.id === activeConversationId;
            const isRunning = RUNNING_STATUSES.has(item.latestStatus);
            return (
              <div
                key={item.id}
                className={`group flex items-start rounded-xl transition ${isActive ? "bg-indigo-50 dark:bg-indigo-950/50" : "hover:bg-subtle"}`}
              >
                <button
                  type="button"
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => onSelect(item.id)}
                  className="focus-ring min-w-0 flex-1 rounded-xl px-3 py-2.5 text-left"
                >
                  <span className={`block truncate text-sm font-semibold ${isActive ? "text-mesh dark:text-indigo-300" : "text-secondary"}`}>
                    {item.title}
                  </span>
                  <span className="mt-1 flex items-center gap-1.5 text-[11px] text-quaternary">
                    {isRunning ? <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500" /> : null}
                    <span>{formatRelativeTime(item.updatedAt)}</span>
                    <span>·</span>
                    <span>{item.exchangeCount} {item.exchangeCount === 1 ? "message" : "messages"}</span>
                  </span>
                </button>
                <div className="relative mr-1 mt-2 shrink-0" data-chat-actions>
                  <button
                    type="button"
                    onClick={() => onActionMenuChange(actionTarget?.id === item.id ? null : item)}
                    aria-expanded={actionTarget?.id === item.id}
                    aria-haspopup="menu"
                    aria-label={`Chat actions for ${item.title}`}
                    className="focus-ring grid h-8 w-8 place-items-center rounded-lg text-quaternary opacity-0 transition hover:bg-elevated hover:text-secondary focus:opacity-100 group-hover:opacity-100"
                  >
                    <MoreIcon />
                  </button>
                  {actionTarget?.id === item.id ? (
                    <div
                      role="menu"
                      aria-label={`Actions for ${item.title}`}
                      className="absolute right-0 top-9 z-30 w-36 rounded-xl border border-line bg-elevated p-1 shadow-menu"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        disabled={isRunning}
                        onClick={() => onShareRequest(item)}
                        title={isRunning ? "Wait for the running chat to finish before sharing it" : "Share chat"}
                        className="focus-ring flex w-full rounded-lg px-3 py-2 text-left text-sm font-semibold text-secondary hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Share
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => onRenameRequest(item)}
                        className="focus-ring flex w-full rounded-lg px-3 py-2 text-left text-sm font-semibold text-secondary hover:bg-subtle"
                      >
                        Rename
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        disabled={isRunning}
                        onClick={() => onDeleteRequest(item)}
                        title={isRunning ? "Cancel the running chat before deleting it" : "Delete chat"}
                        className="focus-ring flex w-full rounded-lg px-3 py-2 text-left text-sm font-semibold text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        Delete
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>

        {history.nextCursor ? (
          <button
            type="button"
            disabled={history.isLoading}
            onClick={onLoadMore}
            className="focus-ring mt-3 w-full rounded-xl px-3 py-2 text-sm font-semibold text-tertiary hover:bg-subtle disabled:opacity-50"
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
