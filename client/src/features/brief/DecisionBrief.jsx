const sections = [
  ["agreements", "Agreements"],
  ["disagreements", "Disagreements"],
  ["tradeOffs", "Trade-offs"],
  ["assumptions", "Assumptions"],
  ["unresolvedQuestions", "Unresolved"],
  ["opinionChanges", "Opinion changes"],
];

export function DecisionBrief({ brief }) {
  if (!brief?.payload) return null;
  const payload = brief.payload;
  const legacyFallback = payload.outcome?.startsWith("The organizer could not generate its normal brief:");
  const isFallback = payload.generationStatus === "fallback" || legacyFallback;
  const outcome = isFallback
    ? "An error occurred while generating the auditable summary. Completed model responses remain available above."
    : payload.outcome;

  return (
    <section className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-soft">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-black uppercase tracking-[0.25em] text-mesh">Neutral organizer</p>
          <h2 className="mt-2 text-3xl font-black text-ink">Auditable decision brief</h2>
        </div>
        <span className={`rounded-full px-4 py-2 text-sm font-bold ${isFallback ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}`}>
          {isFallback ? "Partial summary" : "Turn-linked"}
        </span>
      </div>

      <p className="mt-5 rounded-3xl bg-slate-50 p-5 text-lg leading-8 text-slate-800">{outcome}</p>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        {sections.map(([key, label]) => (
          <BriefSection key={key} label={label} items={payload[key] ?? []} />
        ))}
      </div>

      {payload.invalidItems?.length ? (
        <div className="mt-5 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">
          {payload.invalidItems.length} organizer item(s) referenced missing turns and were excluded from the main brief.
        </div>
      ) : null}
    </section>
  );
}

function BriefSection({ label, items }) {
  return (
    <div className="rounded-3xl border border-slate-200 p-5">
      <h3 className="text-lg font-black text-slate-900">{label}</h3>
      {items.length ? (
        <ul className="mt-3 space-y-3">
          {items.map((item, index) => (
            <li key={`${item.title}-${index}`} className="rounded-2xl bg-slate-50 p-4">
              <p className="font-black text-slate-900">{item.title}</p>
              <p className="mt-1 text-sm leading-6 text-slate-700">{item.text}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {item.sourceTurnIds.map((turnId) => (
                  <button
                    key={turnId}
                    onClick={() => document.getElementById(`turn-${turnId}`)?.scrollIntoView({ behavior: "smooth" })}
                    className="focus-ring rounded-full bg-white px-3 py-1 text-xs font-bold text-mesh shadow-sm"
                  >
                    cite {turnId.slice(0, 8)}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-slate-500">No source-backed item in this section.</p>
      )}
    </div>
  );
}
