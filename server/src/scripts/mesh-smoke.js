import { config } from "../config.js";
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
  models: ["openai/gpt-4o-mini", "google/gemini-2.5-flash"],
  messages: [{ role: "user", content: "Return JSON: {\"ok\":true}" }],
});

console.log(
  rows.map((row) => ({
    model: row.model,
    ok: !row.error && row.content.length > 0,
    latencyMs: row.latencyMs,
  })),
);
