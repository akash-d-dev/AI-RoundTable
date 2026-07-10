import { MarkdownContent } from "./MarkdownContent.jsx";

const auditableSections = [
  ["agreements", "Agreements"],
  ["disagreements", "Disagreements"],
  ["tradeOffs", "Trade-offs"],
  ["assumptions", "Assumptions"],
  ["unresolvedQuestions", "Unresolved"],
  ["opinionChanges", "Opinion changes"],
];

export function SummaryBlock({ brief, mode }) {
  if (!brief?.payload) return null;
  const payload = brief.payload;

  if (mode === "regular") {
    const label = brief.status === "streaming" ? "Writing summary" : brief.status === "stopped" ? "Summary stopped" : "Final summary";
    return (
      <section className="rounded-2xl border border-line bg-surface px-5 py-4 text-[15.5px] shadow-surface">
        <p className="text-[11px] font-bold uppercase tracking-wider text-mesh">{label}</p>
        <MarkdownContent text={payload.outcome} className="mt-2 leading-6 text-secondary" />
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-line bg-surface px-5 py-4 text-[15.5px] shadow-surface">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-bold uppercase tracking-wider text-mesh">Auditable summary</p>
        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">source checked</span>
      </div>
      <div className="mt-2 rounded-xl bg-subtle px-3 py-2 leading-6 text-secondary">
        <MarkdownContent text={payload.outcome} />
      </div>

      <div className="mt-2 space-y-2">
        {auditableSections.map(([key, label]) => {
          const items = payload[key] ?? [];
          if (!items.length) return null;
          return (
            <details key={key} className="rounded-xl border border-line bg-elevated px-3 py-2" open={key === "agreements"}>
              <summary className="cursor-pointer text-xs font-bold text-secondary">
                {label} <span className="font-medium text-quaternary">({items.length})</span>
              </summary>
              <div className="mt-2 space-y-2">
                {items.map((item, index) => (
                  <article key={`${key}-${index}`} className="rounded-xl bg-subtle px-2 py-2 text-xs leading-5">
                    <p className="font-bold text-secondary">{item.title}</p>
                    <MarkdownContent text={item.text} className="mt-1 text-tertiary" />
                    <div className="mt-2 flex flex-wrap gap-1">
                      {item.sourceTurnIds.map((turnId) => (
                        <button
                          key={turnId}
                          type="button"
                          className="focus-ring rounded-full bg-elevated px-2 py-0.5 text-[11px] font-bold text-mesh shadow-surface"
                          onClick={() => document.getElementById(`turn-${turnId}`)?.scrollIntoView({ behavior: "smooth" })}
                        >
                          cite {turnId.slice(0, 8)}
                        </button>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}
