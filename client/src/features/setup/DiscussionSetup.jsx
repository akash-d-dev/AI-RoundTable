import { useEffect, useMemo, useState } from "react";
import { createDiscussion, getModels } from "../../lib/api.js";

const DEFAULT_QUESTION =
  "We are choosing the best launch strategy for a hackathon MVP. Should we optimize for broad appeal, a narrow high-polish workflow, or a technical differentiator?";

export function DiscussionSetup({ onCreated }) {
  const [models, setModels] = useState([]);
  const [selected, setSelected] = useState([]);
  const [question, setQuestion] = useState(DEFAULT_QUESTION);
  const [context, setContext] = useState(
    "We have one week, must use Mesh API visibly, and judges care about uniqueness, polish, completeness, and real-world utility.",
  );
  const [rounds, setRounds] = useState(2);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    getModels()
      .then(({ models: rows }) => {
        setModels(rows);
        setSelected(rows.slice(0, 3).map((model) => model.id));
      })
      .catch((err) => setError(err.message));
  }, []);

  const estimatedCalls = useMemo(() => selected.length + selected.length * rounds + 1, [selected.length, rounds]);

  async function submit(event) {
    event.preventDefault();
    setError("");
    setIsSubmitting(true);
    try {
      const { discussion } = await createDiscussion({
        question,
        context,
        models: selected,
        rounds,
      });
      onCreated(discussion);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  }

  function toggleModel(id) {
    setSelected((current) => {
      if (current.includes(id)) return current.filter((model) => model !== id);
      if (current.length >= 5) return current;
      return [...current, id];
    });
  }

  return (
    <section className="mx-auto grid max-w-7xl gap-8 px-5 pb-16 lg:grid-cols-[1.05fr_0.95fr]">
      <div className="rounded-[2rem] border border-white bg-white/80 p-6 shadow-soft backdrop-blur sm:p-8">
        <p className="mb-4 inline-flex rounded-full bg-indigo-50 px-4 py-2 text-sm font-bold text-mesh">
          Ask once. Inspect every claim.
        </p>
        <h2 className="max-w-3xl text-4xl font-black tracking-tight text-ink sm:text-6xl">
          Multi-model debate without fake consensus.
        </h2>
        <p className="mt-5 max-w-2xl text-lg leading-8 text-slate-600">
          Models answer independently, critique anonymized peers, track position changes, and a neutral organizer cites the exact turns behind each summary item.
        </p>

        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          {["Independent first round", "Dissent preserved", "Clickable citations"].map((item) => (
            <div key={item} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <p className="font-bold text-slate-900">{item}</p>
              <p className="mt-2 text-sm text-slate-600">Designed for decisions where blind spots matter.</p>
            </div>
          ))}
        </div>
      </div>

      <form onSubmit={submit} className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-soft sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-2xl font-black text-ink">Start a room</h2>
            <p className="mt-1 text-sm text-slate-500">3-5 models, 1-3 critique rounds.</p>
          </div>
          <div className="rounded-2xl bg-slate-100 px-4 py-3 text-right">
            <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">Mesh calls</p>
            <p className="text-2xl font-black text-ink">{estimatedCalls}</p>
          </div>
        </div>

        <label className="mt-6 block">
          <span className="text-sm font-bold text-slate-700">Decision question</span>
          <textarea
            className="focus-ring mt-2 min-h-40 w-full rounded-2xl border border-slate-200 bg-slate-50 p-4 text-slate-900"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            minLength={12}
            maxLength={8000}
            required
          />
        </label>

        <label className="mt-4 block">
          <span className="text-sm font-bold text-slate-700">Optional context</span>
          <textarea
            className="focus-ring mt-2 min-h-28 w-full rounded-2xl border border-slate-200 bg-slate-50 p-4 text-slate-900"
            value={context}
            onChange={(event) => setContext(event.target.value)}
            maxLength={16000}
          />
        </label>

        <div className="mt-5">
          <div className="flex items-center justify-between">
            <p className="text-sm font-bold text-slate-700">Models</p>
            <p className="text-xs font-semibold text-slate-500">{selected.length}/5 selected</p>
          </div>
          <div className="mt-3 grid gap-3">
            {models.map((model) => {
              const active = selected.includes(model.id);
              return (
                <button
                  type="button"
                  key={model.id}
                  onClick={() => toggleModel(model.id)}
                  className={`focus-ring rounded-2xl border p-4 text-left transition ${
                    active ? "border-mesh bg-indigo-50" : "border-slate-200 bg-white hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="font-black text-slate-900">{model.label}</p>
                      <p className="text-sm text-slate-500">
                        {model.provider} - {model.roleHint}
                      </p>
                    </div>
                    <span className={`h-4 w-4 rounded-full border ${active ? "border-mesh bg-mesh" : "border-slate-300"}`} />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <label className="mt-5 block">
          <span className="text-sm font-bold text-slate-700">Critique rounds: {rounds}</span>
          <input
            className="mt-3 w-full accent-mesh"
            type="range"
            min="1"
            max="3"
            value={rounds}
            onChange={(event) => setRounds(Number(event.target.value))}
          />
        </label>

        {error ? <p className="mt-4 rounded-2xl bg-red-50 p-4 text-sm font-semibold text-red-700">{error}</p> : null}

        <button
          type="submit"
          disabled={isSubmitting || selected.length < 2}
          className="focus-ring mt-6 w-full rounded-2xl bg-ink px-5 py-4 font-black text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          {isSubmitting ? "Creating room..." : "Start auditable discussion"}
        </button>
      </form>
    </section>
  );
}
