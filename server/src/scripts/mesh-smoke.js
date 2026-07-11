import { config } from "../config.js";
import { DEFAULT_MODELS } from "../../../shared/contracts.js";
import { MeshGateway } from "../services/mesh-client.js";

if (!process.env.LIVE_MESH_SMOKE) {
  console.log("Set LIVE_MESH_SMOKE=true to run a paid Mesh smoke test.");
  process.exit(0);
}

if (!config.meshApiKey) {
  throw new Error("MESHAPI_API_KEY is required for live smoke test.");
}

const mesh = new MeshGateway({ fake: false });
const rows = await mesh.compareInitial({
  models: DEFAULT_MODELS.slice(0, 2),
  messages: [{ role: "user", content: "Return JSON: {\"ok\":true}" }],
});

console.log(
  rows.map((row) => ({
    model: row.model,
    ok: !row.error && row.content.length > 0,
    latencyMs: row.latencyMs,
  })),
);
