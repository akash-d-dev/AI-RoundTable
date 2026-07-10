export const INTERNET_ACCESS = "internet";

export function createToolAccessState() {
  return {
    [INTERNET_ACCESS]: false,
  };
}

export function toggleToolAccess(state, tool) {
  const current = { ...createToolAccessState(), ...state };

  if (tool !== INTERNET_ACCESS) {
    return current;
  }

  return {
    ...current,
    [tool]: !current[tool],
  };
}
