import { MarkdownContent } from "./MarkdownContent.jsx";
import { createSourceTurnResolver, resolveBriefItemSources } from "../../../../shared/auditable-citations.js";

const auditableSections = [
  ["agreements", "Agreements"],
  ["disagreements", "Disagreements"],
  ["tradeOffs", "Trade-offs"],
  ["assumptions", "Assumptions"],
  ["unresolvedQuestions", "Unresolved"],
  ["opinionChanges", "Opinion changes"],
];

export function SummaryBlock({ brief, mode, turns = [] }) {
  if (!brief?.payload) return null;
  const payload = brief.payload;

  if (mode === "regular") {
    return (
      <section className="rounded-2xl border border-line bg-surface px-5 py-4 text-[15.5px] shadow-surface">
        <MarkdownContent text={payload.outcome} className="leading-6 text-secondary" />
      </section>
    );
  }

  const legacyFallback = payload.outcome?.startsWith("The organizer could not generate its normal brief:");
  const isFallback = payload.generationStatus === "fallback" || legacyFallback;
  const outcome = isFallback
    ? "An error occurred while generating the auditable summary. Completed model responses remain available above."
    : payload.outcome;
  const resolveSourceTurnId = createSourceTurnResolver(turns);
  const recoveredItems = (payload.invalidItems ?? []).flatMap((item) => {
    const resolved = resolveBriefItemSources(item, resolveSourceTurnId);
    return resolved ? [resolved] : [];
  });
  const sections = recoveredItems.length
    ? [...auditableSections, ["recoveredItems", "Recovered audit details"]]
    : auditableSections;

  return (
    <section className="rounded-2xl border border-line bg-surface px-5 py-4 text-[15.5px] shadow-surface">
      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${isFallback ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}`}>
        {isFallback ? "partial summary" : "turn-linked"}
      </span>
      <div className="mt-2 rounded-xl bg-subtle px-3 py-2 leading-6 text-secondary">
        <MarkdownContent text={outcome} />
      </div>

      <div className="mt-2 space-y-2">
        {sections.map(([key, label]) => {
          const items = key === "recoveredItems" ? recoveredItems : payload[key] ?? [];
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
