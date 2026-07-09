import "dotenv/config";

export const config = {
  env: process.env.NODE_ENV ?? "development",
  port: Number(process.env.PORT ?? 3000),
  meshApiKey: process.env.MESHAPI_API_KEY ?? "",
  meshBaseUrl: process.env.MESH_BASE_URL ?? "https://api.meshapi.ai",
  databaseUrl: process.env.DATABASE_URL ?? "",
  directUrl: process.env.DIRECT_URL ?? "",
  organizerModel: process.env.ORGANIZER_MODEL ?? "google/gemini-2.5-flash",
  fakeMesh: process.env.MESH_FAKE === "true" || process.env.NODE_ENV === "test",
  retentionHours: Number(process.env.RETENTION_HOURS ?? 24),
  rateLimitMax: Number(process.env.RATE_LIMIT_MAX ?? 60),
};

export function assertRuntimeConfig() {
  if (!config.fakeMesh && !config.meshApiKey) {
    throw new Error("MESHAPI_API_KEY is required unless MESH_FAKE=true.");
  }
}
