import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  use: {
    baseURL: "http://127.0.0.1:4183",
    trace: "on-first-retry",
  },
  webServer: {
    command: "npm run build && MESH_FAKE=true RATE_LIMIT_MAX=1000 GUEST_IP_HASH_SECRET=e2e-guest-secret CLIENT_IP_SOURCE=railway PORT=4183 npm start",
    url: "http://127.0.0.1:4183",
    reuseExistingServer: false,
  },
});
