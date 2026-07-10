import { useCallback, useEffect, useState } from "react";
import { applyTheme, resolveTheme, storeTheme } from "./theme.js";

export function useTheme() {
  const [theme, setTheme] = useState(() => resolveTheme());

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((current) => {
      const next = current === "dark" ? "light" : "dark";
      storeTheme(next);
      return next;
    });
  }, []);

  return { theme, toggleTheme };
}
