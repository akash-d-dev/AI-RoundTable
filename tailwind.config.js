/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./client/src/**/*.{js,jsx}"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        ink: "#111827",
        paper: "#f8fafc",
        mesh: "#4f46e5",
        canvas: "rgb(var(--color-canvas) / <alpha-value>)",
        surface: "rgb(var(--color-surface) / <alpha-value>)",
        elevated: "rgb(var(--color-elevated) / <alpha-value>)",
        subtle: "rgb(var(--color-subtle) / <alpha-value>)",
        muted: "rgb(var(--color-muted) / <alpha-value>)",
        line: "rgb(var(--color-border) / <alpha-value>)",
        "line-strong": "rgb(var(--color-border-strong) / <alpha-value>)",
        primary: "rgb(var(--color-text-primary) / <alpha-value>)",
        secondary: "rgb(var(--color-text-secondary) / <alpha-value>)",
        tertiary: "rgb(var(--color-text-muted) / <alpha-value>)",
        quaternary: "rgb(var(--color-text-subtle) / <alpha-value>)",
        strong: "rgb(var(--color-strong) / <alpha-value>)",
        "strong-hover": "rgb(var(--color-strong-hover) / <alpha-value>)",
        "on-strong": "rgb(var(--color-on-strong) / <alpha-value>)",
      },
      boxShadow: {
        soft: "0 20px 60px rgba(15, 23, 42, 0.10)",
        surface: "var(--shadow-surface)",
        menu: "var(--shadow-menu)",
      },
    },
  },
  plugins: [],
};
