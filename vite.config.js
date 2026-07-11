import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": "http://localhost:3000",
    },
  },
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks: {
          "react-vendor": ["react", "react-dom", "react-dom/client"],
          "markdown-vendor": ["react-markdown"],
          "validation-vendor": ["zod"],
        },
      },
    },
  },
  test: {
    environment: "node",
    include: ["client/**/*.test.js", "server/**/*.test.js", "shared/**/*.test.js"],
  },
});
