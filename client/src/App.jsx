import { useEffect, useMemo, useState } from "react";
import { getDiscussion } from "./lib/api.js";
import { DiscussionSetup } from "./features/setup/DiscussionSetup.jsx";
import { DiscussionRoom } from "./features/room/DiscussionRoom.jsx";

export default function App() {
  const initialId = useMemo(() => new URLSearchParams(window.location.search).get("discussion"), []);
  const [discussionId, setDiscussionId] = useState(initialId);
  const [initialSnapshot, setInitialSnapshot] = useState(null);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    if (!discussionId) return;
    const url = new URL(window.location.href);
    url.searchParams.set("discussion", discussionId);
    window.history.replaceState({}, "", url);

    getDiscussion(discussionId)
      .then(setInitialSnapshot)
      .catch((error) => setLoadError(error.message));
  }, [discussionId]);

  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_top_left,#e0e7ff,transparent_32rem),#f8fafc]">
      <header className="mx-auto flex max-w-7xl items-center justify-between px-5 py-6">
        <button
          className="focus-ring rounded-2xl text-left"
          onClick={() => {
            setDiscussionId(null);
            setInitialSnapshot(null);
            window.history.replaceState({}, "", "/");
          }}
        >
          <p className="text-sm font-semibold uppercase tracking-[0.25em] text-mesh">Mesh Hack 2026</p>
          <h1 className="text-2xl font-black tracking-tight text-ink sm:text-3xl">Auditable AI Decision Room</h1>
        </button>
        <div className="hidden rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm sm:block">
          Every AI call routes through Mesh
        </div>
      </header>

      {discussionId ? (
        <DiscussionRoom
          discussionId={discussionId}
          initialSnapshot={initialSnapshot}
          loadError={loadError}
          onNewRoom={() => setDiscussionId(null)}
        />
      ) : (
        <DiscussionSetup onCreated={(discussion) => setDiscussionId(discussion.id)} />
      )}
    </main>
  );
}
