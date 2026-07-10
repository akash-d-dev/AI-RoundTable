export function createCollapseState() {
  return {
    collapsedRounds: {},
  };
}

export function normalizeCollapseState(state) {
  return {
    collapsedRounds: state?.collapsedRounds && typeof state.collapsedRounds === "object" ? state.collapsedRounds : {},
  };
}

export function collectRoundKeys(conversation) {
  const keys = [];

  for (const exchange of conversation?.exchanges ?? []) {
    const discussionId = exchange.discussion?.id;
    if (!discussionId) continue;

    const roundNumbers = new Set();
    for (const turn of exchange.turns ?? []) {
      roundNumbers.add(turn.round);
    }

    for (const roundNumber of roundNumbers) {
      keys.push(`${discussionId}:${roundNumber}`);
    }
  }

  return keys;
}

export function areAllRoundsCollapsed(state, roundKeys) {
  if (!roundKeys.length) return false;

  const current = normalizeCollapseState(state);
  return roundKeys.every((roundKey) => current.collapsedRounds[roundKey]);
}

export function toggleAllRoundsState(state, roundKeys) {
  const current = normalizeCollapseState(state);

  if (areAllRoundsCollapsed(current, roundKeys)) {
    return createCollapseState();
  }

  const collapsedRounds = { ...current.collapsedRounds };
  for (const roundKey of roundKeys) {
    collapsedRounds[roundKey] = true;
  }

  return { collapsedRounds };
}

export function toggleRoundState(state, roundKey) {
  const current = normalizeCollapseState(state);
  const collapsedRounds = { ...current.collapsedRounds };

  if (collapsedRounds[roundKey]) {
    delete collapsedRounds[roundKey];
  } else {
    collapsedRounds[roundKey] = true;
  }

  return { ...current, collapsedRounds };
}
