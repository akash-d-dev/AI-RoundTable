import { assertRuntimeConfig, config } from "./config.js";
import { buildApp } from "./app.js";
import { createStore } from "./db/index.js";
import { DiscussionOrchestrator } from "./services/discussion-orchestrator.js";
import { MeshGateway } from "./services/mesh-client.js";
import { TavilySearchService } from "./services/internet-search.js";

assertRuntimeConfig();

const store = createStore();
await store.migrate();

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

setInterval(() => {
  store.deleteExpired().catch((error) => {
    console.error("Failed to delete expired discussions", error);
  });
}, 60 * 60 * 1000).unref();

const app = await buildApp({ store, orchestrator });

await app.listen({ host: "0.0.0.0", port: config.port });
