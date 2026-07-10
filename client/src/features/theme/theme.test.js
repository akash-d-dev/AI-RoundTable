import { describe, expect, it } from "vitest";
import {
  THEME_STORAGE_KEY,
  applyTheme,
  preferredTheme,
  readStoredTheme,
  resolveTheme,
  storeTheme,
} from "./theme.js";

function createStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    value: (key) => values.get(key),
  };
}

describe("theme preferences", () => {
  it("accepts only supported stored values", () => {
    expect(readStoredTheme(createStorage({ [THEME_STORAGE_KEY]: "dark" }))).toBe("dark");
    expect(readStoredTheme(createStorage({ [THEME_STORAGE_KEY]: "sepia" }))).toBeNull();
  });

  it("falls back safely when storage is unavailable", () => {
    const storage = { getItem: () => { throw new Error("blocked"); } };
    expect(readStoredTheme(storage)).toBeNull();
  });

  it("uses the system preference when no explicit choice exists", () => {
    expect(preferredTheme(() => ({ matches: true }))).toBe("dark");
    expect(preferredTheme(() => ({ matches: false }))).toBe("light");
    expect(resolveTheme({ storage: createStorage(), matchMedia: () => ({ matches: true }) })).toBe("dark");
  });

  it("gives a stored choice precedence over the system preference", () => {
    const storage = createStorage({ [THEME_STORAGE_KEY]: "light" });
    expect(resolveTheme({ storage, matchMedia: () => ({ matches: true }) })).toBe("light");
  });

  it("applies and persists an explicit theme", () => {
    const classes = new Set();
    const root = {
      classList: { toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name) },
      style: {},
    };
    const storage = createStorage();

    applyTheme("dark", root);
    expect(classes.has("dark")).toBe(true);
    expect(root.style.colorScheme).toBe("dark");
    expect(storeTheme("dark", storage)).toBe(true);
    expect(storage.value(THEME_STORAGE_KEY)).toBe("dark");

    applyTheme("light", root);
    expect(classes.has("dark")).toBe(false);
    expect(root.style.colorScheme).toBe("light");
  });
});
