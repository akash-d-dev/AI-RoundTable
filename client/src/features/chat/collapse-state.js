export function createCollapseState() {
  return {
    compact: false,
    collapsedRounds: {},
  };
}

export function normalizeCollapseState(state) {
  return {
    compact: Boolean(state?.compact),
    collapsedRounds: state?.collapsedRounds && typeof state.collapsedRounds === "object" ? state.collapsedRounds : {},
  };
}

export function toggleCompactState(state) {
  const current = normalizeCollapseState(state);

  if (current.compact) {
    return createCollapseState();
  }

  return { ...current, compact: true };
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
