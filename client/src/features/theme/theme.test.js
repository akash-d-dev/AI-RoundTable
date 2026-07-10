import { describe, expect, it } from "vitest";
import {
  THEME_STORAGE_KEY,
  applyTheme,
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

  it("defaults to light when no explicit choice exists", () => {
    expect(resolveTheme({ storage: createStorage() })).toBe("light");
  });

  it("uses a stored choice when one exists", () => {
    const storage = createStorage({ [THEME_STORAGE_KEY]: "light" });
    expect(resolveTheme({ storage })).toBe("light");
    expect(resolveTheme({ storage: createStorage({ [THEME_STORAGE_KEY]: "dark" }) })).toBe("dark");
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
