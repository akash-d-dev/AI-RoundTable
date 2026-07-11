import "dotenv/config";

function positiveInteger(value, fallback, max = Number.MAX_SAFE_INTEGER) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, max) : fallback;
}

export function isCompareDemoEnabled(environment = process.env, argv = process.argv) {
  return environment.MESH_COMPARE_DEMO === "true" || argv.includes("--demo");
}

export const config = {
  env: process.env.NODE_ENV ?? "development",
  port: Number(process.env.PORT ?? 3000),
  meshApiKey: process.env.MESHAPI_API_KEY ?? "",
  meshBaseUrl: process.env.MESH_BASE_URL ?? "https://api.meshapi.ai",
  meshCompareDemo: isCompareDemoEnabled(),
  databaseUrl: process.env.DATABASE_URL ?? "",
  directUrl: process.env.DIRECT_URL ?? "",
  organizerModel: process.env.ORGANIZER_MODEL ?? "anthropic/claude-haiku-4.5",
  tavilyApiKey: process.env.TAVILY_API_KEY ?? "",
  tavilySearchUrl: process.env.TAVILY_SEARCH_URL ?? "https://api.tavily.com/search",
  internetSearchTimeoutMs: Number(process.env.INTERNET_SEARCH_TIMEOUT_MS ?? 20_000),
  participantResponseTimeoutMs: positiveInteger(process.env.PARTICIPANT_RESPONSE_TIMEOUT_MS, 90_000),
  summaryResponseTimeoutMs: positiveInteger(process.env.SUMMARY_RESPONSE_TIMEOUT_MS, 45_000),
  summaryMaxAttempts: positiveInteger(process.env.SUMMARY_MAX_ATTEMPTS, 2, 3),
  fakeMesh: process.env.MESH_FAKE === "true" || process.env.NODE_ENV === "test",
  retentionHours: Number(process.env.RETENTION_HOURS ?? 24),
  rateLimitMax: Number(process.env.RATE_LIMIT_MAX ?? 60),
  guestMeshHitLimit: Number(process.env.GUEST_MESH_HIT_LIMIT ?? 50),
  guestIpHashSecret: process.env.GUEST_IP_HASH_SECRET ?? "",
  clientIpSource:
    process.env.CLIENT_IP_SOURCE ?? (process.env.NODE_ENV === "production" ? "railway" : "socket"),
  appOrigin: process.env.APP_ORIGIN ?? (process.env.NODE_ENV === "production" ? "" : "http://localhost:5173"),
  googleClientId: process.env.GOOGLE_CLIENT_ID ?? "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
  googleOAuthRedirectUri:
    process.env.GOOGLE_OAUTH_REDIRECT_URI ?? "http://localhost:3000/api/auth/google/callback",
  googleAuthorizationUrl: process.env.GOOGLE_AUTHORIZATION_URL ?? "https://accounts.google.com/o/oauth2/v2/auth",
  googleTokenUrl: process.env.GOOGLE_TOKEN_URL ?? "https://oauth2.googleapis.com/token",
  googleUserInfoUrl: process.env.GOOGLE_USERINFO_URL ?? "https://openidconnect.googleapis.com/v1/userinfo",
  sessionSecret: process.env.SESSION_SECRET ?? "",
  authSessionDays: Number(process.env.AUTH_SESSION_DAYS ?? 30),
};

export function assertRuntimeConfig() {
  if (config.fakeMesh && config.meshCompareDemo) {
    throw new Error("MESH_FAKE and Mesh Compare diagnostic mode cannot be enabled together.");
  }
  if (!config.fakeMesh && !config.meshApiKey) {
    throw new Error("MESHAPI_API_KEY is required unless MESH_FAKE=true.");
  }
}
