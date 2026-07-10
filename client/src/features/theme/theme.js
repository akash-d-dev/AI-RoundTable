export const THEME_STORAGE_KEY = "ai-council:theme:v1";
export const THEMES = Object.freeze(["light", "dark"]);

export function isTheme(value) {
  return THEMES.includes(value);
}

export function readStoredTheme(storage) {
  try {
    const target = storage === undefined ? globalThis.localStorage : storage;
    const value = target?.getItem(THEME_STORAGE_KEY);
    return isTheme(value) ? value : null;
  } catch {
    return null;
  }
}

export function resolveTheme({ storage } = {}) {
  return readStoredTheme(storage) ?? "light";
}

export function applyTheme(theme, root = globalThis.document?.documentElement) {
  if (!root || !isTheme(theme)) return;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
}

export function storeTheme(theme, storage) {
  if (!isTheme(theme)) return false;
  try {
    const target = storage === undefined ? globalThis.localStorage : storage;
    target?.setItem(THEME_STORAGE_KEY, theme);
    return true;
  } catch {
    return false;
  }
}
