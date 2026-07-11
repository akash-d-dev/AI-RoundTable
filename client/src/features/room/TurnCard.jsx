export function TurnCard({ turn }) {
  const refrained = Boolean(turn.payload?.refrained);
  const claimCount = turn.payload?.claims?.length ?? 0;

  return (
    <article id={`turn-${turn.id}`} className="scroll-mt-6 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-black uppercase tracking-widest text-mesh">{turn.alias}</p>
          <h3 className="font-black text-slate-900">{turn.model}</h3>
          <p className="mt-1 text-sm text-slate-500">
            Round {turn.round} - {turn.phase} - {turn.latencyMs ?? 0} ms
          </p>
        </div>
        <span
          className={`rounded-full px-3 py-1 text-xs font-bold ${
            turn.status === "completed" ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"
          }`}
        >
          {turn.status}
        </span>
      </div>

      {turn.error ? (
        <p className="mt-4 rounded-2xl bg-red-50 p-4 text-sm font-semibold text-red-700" role="alert">
          An error occurred while generating this model response.
        </p>
      ) : refrained ? (
        <p className="mt-4 rounded-2xl bg-slate-50 p-4 text-sm italic text-slate-500">Refrained from speaking this round.</p>
      ) : (
        <>
          <p className="mt-4 whitespace-pre-wrap text-slate-800">{turn.payload?.position || turn.content}</p>

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <Metric label="Claims" value={claimCount} />
            <Metric label="Changed view" value={turn.payload?.changedPosition ? "Yes" : "No"} />
          </div>

          {turn.payload?.claims?.length ? (
            <div className="mt-4">
              <p className="text-xs font-black uppercase tracking-widest text-slate-500">Claims</p>
              <ul className="mt-2 space-y-2">
                {turn.payload.claims.map((claim) => (
                  <li key={claim.id} className="rounded-2xl bg-slate-50 p-3 text-sm text-slate-700">
                    <span className="font-bold text-slate-900">{claim.confidence}</span> - {claim.text}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {turn.payload?.strongestDisagreement ? (
            <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <span className="font-black">Strongest disagreement:</span> {turn.payload.strongestDisagreement}
            </div>
          ) : null}
        </>
      )}
    </article>
  );
}

function Metric({ label, value }) {
  return (
    <div className="rounded-2xl bg-slate-50 p-3">
      <p className="text-xs font-bold uppercase tracking-widest text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-black text-slate-900">{value}</p>
    </div>
  );
}
