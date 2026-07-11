export function createSourceTurnResolver(turns = []) {
  const turnIds = new Set(turns.map((turn) => turn.id));
  const claimEntries = turns.flatMap((turn) =>
    (turn.payload?.claims ?? [])
      .filter((claim) => typeof claim?.id === "string" && claim.id.trim())
      .map((claim) => ({ claimId: claim.id.trim(), turnId: turn.id })),
  );

  return (sourceId) => {
    if (typeof sourceId !== "string" || !sourceId.trim()) return null;
    const candidate = sourceId.trim();
    if (turnIds.has(candidate)) return candidate;

    const matchingTurnIds = new Set(
      claimEntries
        .filter(({ claimId }) => claimId === candidate || claimId.endsWith(candidate) || candidate.endsWith(claimId))
        .map(({ turnId }) => turnId),
    );
    return matchingTurnIds.size === 1 ? [...matchingTurnIds][0] : null;
  };
}

export function resolveBriefItemSources(item, resolveSourceTurnId) {
  if (!Array.isArray(item?.sourceTurnIds) || !item.sourceTurnIds.length) return null;
  const resolved = item.sourceTurnIds.map(resolveSourceTurnId);
  if (resolved.some((turnId) => !turnId)) return null;
  return { ...item, sourceTurnIds: [...new Set(resolved)] };
}
