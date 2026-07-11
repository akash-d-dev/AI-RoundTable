import { useEffect, useState } from "react";
import { getSharedConversation } from "../../lib/api.js";
import { toggleRoundState } from "./collapse-state.js";
import { Thread } from "./Thread.jsx";
import { useTheme } from "../theme/useTheme.js";

export function SharedConversationPage({ token }) {
  const { theme, toggleTheme } = useTheme();
  const [state, setState] = useState({ status: "loading", snapshot: null, sharedAt: null, error: "" });
  const [collapseState, setCollapseState] = useState({ collapsedRounds: {} });

  useEffect(() => {
    let active = true;
    let robots = document.querySelector('meta[name="robots"]');
    const createdRobots = !robots;
    if (!robots) {
      robots = document.createElement("meta");
      robots.name = "robots";
      document.head.appendChild(robots);
    }
    const previousRobots = robots.content;
    robots.content = "noindex, nofollow";

    getSharedConversation(token).then(
      ({ snapshot, sharedAt }) => {
        if (!active) return;
        document.title = `${snapshot.conversation.title} | AI RoundTable`;
        setState({ status: "ready", snapshot, sharedAt, error: "" });
      },
      (error) => {
        if (active) setState({ status: "error", snapshot: null, sharedAt: null, error: error.message });
      },
    );

    return () => {
      active = false;
      document.title = "AI RoundTable";
      if (createdRobots) robots.remove();
      else robots.content = previousRobots;
    };
  }, [token]);

  return (
    <main className="flex min-h-screen flex-col bg-canvas text-sm text-primary">
      <header className="sticky top-0 z-20 border-b border-line bg-surface/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-[1216px] items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-base font-black text-primary">AI RoundTable</span>
              <span className="rounded-full bg-indigo-50 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-mesh dark:bg-indigo-950/60 dark:text-indigo-300">
                Shared chat
              </span>
            </div>
            {state.snapshot ? <h1 className="mt-1 truncate text-sm font-semibold text-secondary">{state.snapshot.conversation.title}</h1> : null}
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Use ${theme === "dark" ? "light" : "dark"} theme`}
            className="focus-ring rounded-xl border border-line px-3 py-2 text-xs font-bold text-secondary hover:bg-subtle"
          >
            {theme === "dark" ? "Light" : "Dark"}
          </button>
        </div>
      </header>

      {state.status === "loading" ? (
        <div className="flex flex-1 items-center justify-center p-6 text-sm font-semibold text-tertiary" role="status">Loading shared chat...</div>
      ) : null}
      {state.status === "error" ? (
        <section className="mx-auto flex max-w-lg flex-1 flex-col items-center justify-center px-6 text-center">
          <h1 className="text-2xl font-bold text-primary">Shared chat unavailable</h1>
          <p className="mt-3 leading-6 text-tertiary">This link may have been stopped or replaced by its owner.</p>
        </section>
      ) : null}
      {state.snapshot ? (
        <>
          <Thread
            conversation={state.snapshot}
            mode={state.snapshot.conversation.mode}
            collapseState={collapseState}
            autoScroll={false}
            onToggleRound={(roundKey) => setCollapseState((current) => toggleRoundState(current, roundKey))}
          />
          <footer className="border-t border-line px-4 py-4 text-center text-xs text-quaternary">
            Read-only snapshot shared {formatSharedAt(state.sharedAt)}
          </footer>
        </>
      ) : null}
    </main>
  );
}

function formatSharedAt(value) {
  if (!value) return "recently";
  return new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
