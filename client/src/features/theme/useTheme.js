import { useCallback, useEffect, useState } from "react";
import { applyTheme, readStoredTheme, resolveTheme, storeTheme } from "./theme.js";

export function useTheme() {
  const [theme, setTheme] = useState(() => resolveTheme());
  const [hasExplicitTheme, setHasExplicitTheme] = useState(() => Boolean(readStoredTheme()));

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (hasExplicitTheme || typeof matchMedia !== "function") return undefined;
    const query = matchMedia("(prefers-color-scheme: dark)");
    const update = (event) => setTheme(event.matches ? "dark" : "light");
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, [hasExplicitTheme]);

  const toggleTheme = useCallback(() => {
    setHasExplicitTheme(true);
    setTheme((current) => {
      const next = current === "dark" ? "light" : "dark";
      storeTheme(next);
      return next;
    });
  }, []);

  return { theme, hasExplicitTheme, toggleTheme };
}
