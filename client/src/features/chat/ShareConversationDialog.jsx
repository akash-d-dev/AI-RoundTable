import { useEffect, useRef, useState } from "react";
import {
  createConversationShare,
  getConversationShare,
  refreshConversationShare,
  revokeConversationShare,
} from "../../lib/api.js";

export function ShareConversationDialog({ conversation, onClose }) {
  const closeButtonRef = useRef(null);
  const statusRef = useRef("loading");
  const [share, setShare] = useState(null);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  statusRef.current = status;

  useEffect(() => {
    let active = true;
    closeButtonRef.current?.focus();
    getConversationShare(conversation.id).then(
      ({ share: value }) => {
        if (!active) return;
        setShare(value);
        setStatus("ready");
      },
      (requestError) => {
        if (!active) return;
        setError(requestError.message);
        setStatus("ready");
      },
    );
    const onKeyDown = (event) => {
      if (event.key === "Escape" && statusRef.current !== "saving") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      active = false;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [conversation.id, onClose]);

  async function createLink() {
    await run(async () => {
      const result = await createConversationShare(conversation.id);
      setShare(result.share);
    });
  }

  async function refreshLink() {
    await run(async () => {
      const result = await refreshConversationShare(conversation.id);
      setShare(result.share);
      setCopied(false);
    });
  }

  async function stopSharing() {
    await run(async () => {
      await revokeConversationShare(conversation.id);
      setShare({ active: false });
      setCopied(false);
    });
  }

  async function run(action) {
    setStatus("saving");
    setError("");
    try {
      await action();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setStatus("ready");
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(absoluteShareUrl(share.url));
      setCopied(true);
      setError("");
    } catch {
      setError("Could not copy the link. Select and copy it manually.");
    }
  }

  const isSaving = status === "saving";
  const url = share?.active ? absoluteShareUrl(share.url) : "";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSaving) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-chat-title"
        className="w-full max-w-lg rounded-2xl border border-line bg-elevated p-5 shadow-menu"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id="share-chat-title" className="text-lg font-bold text-primary">Share chat</h2>
            <p className="mt-1 truncate text-sm font-semibold text-secondary">{conversation.title}</p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            disabled={isSaving}
            onClick={onClose}
            aria-label="Close share dialog"
            className="focus-ring grid h-9 w-9 shrink-0 place-items-center rounded-lg text-xl text-tertiary hover:bg-subtle disabled:opacity-50"
          >
            ×
          </button>
        </div>

        {status === "loading" ? <p className="mt-5 text-sm font-semibold text-tertiary" role="status">Checking share status...</p> : null}

        {status !== "loading" && !share?.active ? (
          <>
            <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              Anyone with the link can read a frozen copy of this chat without logging in. Later messages stay private until you update the shared copy.
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" disabled={isSaving} onClick={onClose} className="focus-ring rounded-xl px-4 py-2 text-sm font-semibold text-secondary hover:bg-subtle">Cancel</button>
              <button type="button" disabled={isSaving} onClick={createLink} className="focus-ring rounded-xl bg-strong px-4 py-2 text-sm font-bold text-on-strong disabled:opacity-60">
                {isSaving ? "Creating..." : "Create public link"}
              </button>
            </div>
          </>
        ) : null}

        {share?.active ? (
          <>
            <p className="mt-5 text-sm leading-6 text-tertiary">Anyone with this link can view the shared snapshot.</p>
            <div className="mt-3 flex gap-2">
              <input
                aria-label="Shared chat link"
                readOnly
                value={url}
                onFocus={(event) => event.target.select()}
                className="focus-ring min-w-0 flex-1 rounded-xl border border-line-strong bg-surface px-3 py-2 text-sm text-secondary"
              />
              <button type="button" disabled={isSaving} onClick={copyLink} className="focus-ring rounded-xl bg-strong px-4 py-2 text-sm font-bold text-on-strong disabled:opacity-60">
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <p className="mt-2 text-xs text-quaternary">Snapshot updated {formatUpdatedAt(share.updatedAt)}</p>
            <div className="mt-5 flex flex-wrap justify-between gap-2">
              <button type="button" disabled={isSaving} onClick={stopSharing} className="focus-ring rounded-xl px-4 py-2 text-sm font-bold text-red-600 hover:bg-red-50 disabled:opacity-60 dark:text-red-400 dark:hover:bg-red-950/40">
                Stop sharing
              </button>
              <button type="button" disabled={isSaving} onClick={refreshLink} className="focus-ring rounded-xl border border-line-strong px-4 py-2 text-sm font-bold text-secondary hover:bg-subtle disabled:opacity-60">
                {isSaving ? "Updating..." : "Update shared copy"}
              </button>
            </div>
          </>
        ) : null}

        {error ? <p className="mt-3 text-sm font-semibold text-red-700 dark:text-red-400" role="alert">{error}</p> : null}
      </section>
    </div>
  );
}

function absoluteShareUrl(path) {
  return new URL(path, window.location.origin).href;
}

function formatUpdatedAt(value) {
  if (!value) return "recently";
  return new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
