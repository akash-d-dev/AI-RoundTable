(() => {
  const key = "ai-council:theme:v1";
  let stored = null;
  try {
    stored = localStorage.getItem(key);
  } catch {}
  const theme = stored === "light" || stored === "dark" ? stored : "light";
  document.documentElement.classList.toggle("dark", theme === "dark");
  document.documentElement.style.colorScheme = theme;
})();
