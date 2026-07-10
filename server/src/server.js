import { assertRuntimeConfig, config } from "./config.js";
import { buildApp } from "./app.js";
import { createStore } from "./db/index.js";
import { PrismaStore } from "./db/prisma-store.js";
import { DiscussionOrchestrator } from "./services/discussion-orchestrator.js";
import { MeshGateway } from "./services/mesh-client.js";
import { TavilySearchService } from "./services/internet-search.js";
import { AuthService } from "./services/auth.js";
import { GuestAccessService } from "./services/guest-access.js";

assertRuntimeConfig();

if (config.meshCompareDemo) {
  console.warn("Mesh Compare diagnostic mode is active. Real model usage may still be billed.");
}

const store = createStore();
await store.migrate();
const persistentStore = config.databaseUrl ? new PrismaStore() : null;
await persistentStore?.migrate();

const meshGateway = new MeshGateway();
const internetSearch = new TavilySearchService({
  apiKey: config.tavilyApiKey,
  searchUrl: config.tavilySearchUrl,
  timeoutMs: config.internetSearchTimeoutMs,
});
const orchestrator = new DiscussionOrchestrator({
  store,
  meshGateway,
  internetSearch,
  retentionHours: config.retentionHours,
});
const persistentOrchestrator = persistentStore
  ? new DiscussionOrchestrator({
      store: persistentStore,
      meshGateway,
      internetSearch,
      retentionHours: config.retentionHours,
    })
  : null;
const authService = new AuthService({ repository: persistentStore });
const guestQuotaRepository = config.fakeMesh ? store : persistentStore;
const guestAccessService = guestQuotaRepository
  ? new GuestAccessService({
      repository: guestQuotaRepository,
      limit: config.guestMeshHitLimit,
      ipHashSecret: config.guestIpHashSecret || (config.fakeMesh ? "fake-mesh-guest-quota" : ""),
      clientIpSource: config.clientIpSource,
    })
  : null;

setInterval(() => {
  store.deleteExpired().catch((error) => {
    console.error("Failed to delete expired discussions", error);
  });
  persistentStore?.deleteExpired().catch((error) => {
    console.error("Failed to delete expired saved chats", error);
  });
}, 60 * 60 * 1000).unref();

const app = await buildApp({
  store,
  orchestrator,
  persistentStore,
  persistentOrchestrator,
  authService,
  guestAccessService,
});

await app.listen({ host: "0.0.0.0", port: config.port });
