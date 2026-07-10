import { describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { MemoryStore } from "../db/memory-store.js";
import { AuthService } from "../services/auth.js";

const noopOrchestrator = {};

function cookieValue(setCookie, name) {
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
  return cookies.find((cookie) => cookie.startsWith(`${name}=`))?.split(";")[0];
}

function settings() {
  return {
    env: "test",
    appOrigin: "http://localhost:5173",
    googleClientId: "client-id",
    googleClientSecret: "client-secret",
    googleOAuthRedirectUri: "http://localhost:3000/api/auth/google/callback",
    googleAuthorizationUrl: "https://accounts.google.test/auth",
    googleTokenUrl: "https://accounts.google.test/token",
    googleUserInfoUrl: "https://accounts.google.test/userinfo",
    sessionSecret: "session-secret",
    authSessionDays: 30,
  };
}

function repository() {
  const users = new Map();
  const sessions = new Map();
  return {
    async upsertGoogleUser(input) {
      const user = { id: "user-1", ...input };
      users.set(user.id, user);
      return user;
    },
    async createAuthSession(input) {
      sessions.set(input.tokenDigest, { id: "session-1", ...input, user: users.get(input.userId) });
    },
    async findAuthSessionByTokenDigest(digest) {
      return sessions.get(digest) ?? null;
    },
    async deleteAuthSessionByTokenDigest(digest) {
      sessions.delete(digest);
    },
  };
}

describe("auth routes", () => {
  it("leaves guest use available when Google login is not configured", async () => {
    const app = await buildApp({ store: new MemoryStore(), orchestrator: noopOrchestrator });
    try {
      expect((await app.inject({ method: "GET", url: "/api/auth/me" })).json()).toEqual({
        authenticated: false,
        user: null,
      });
      const login = await app.inject({ method: "GET", url: "/api/auth/google" });
      expect(login.statusCode).toBe(200);
      expect(login.body).toContain('"ok":false');
      expect(login.body).toContain("not configured");
    } finally {
      await app.close();
    }
  });

  it("validates OAuth state, creates a hashed session, and supports logout", async () => {
    const authService = new AuthService({
      repository: repository(),
      settings: settings(),
      fetchImpl: async (url) => {
        if (url.includes("/token")) {
          return new Response(JSON.stringify({ access_token: "google-access-token" }), { status: 200 });
        }
        return new Response(
          JSON.stringify({ sub: "google-subject", email: "person@example.test", email_verified: true, name: "Person" }),
          { status: 200 },
        );
      },
    });
    const app = await buildApp({ store: new MemoryStore(), orchestrator: noopOrchestrator, authService });
    try {
      const start = await app.inject({ method: "GET", url: "/api/auth/google" });
      expect(start.statusCode).toBe(302);
      expect(start.headers.location).toContain("state=");
      const oauthCookie = cookieValue(start.headers["set-cookie"], "ai_council_oauth_state");
      const state = new URL(start.headers.location).searchParams.get("state");

      const callback = await app.inject({
        method: "GET",
        url: `/api/auth/google/callback?code=code&state=${encodeURIComponent(state)}`,
        headers: { cookie: oauthCookie },
      });
      expect(callback.statusCode).toBe(200);
      expect(callback.body).toContain('"ok":true');
      expect(callback.body).toContain('"displayName":"Person"');
      expect(callback.body).toContain('BroadcastChannel("ai-council:auth:v1")');
      expect(callback.headers["cross-origin-opener-policy"]).toBe("same-origin-allow-popups");
      const sessionCookie = cookieValue(callback.headers["set-cookie"], "ai_council_session");
      expect(sessionCookie).toBeTruthy();

      const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie: sessionCookie } });
      expect(me.json()).toMatchObject({ authenticated: true, user: { email: "person@example.test", displayName: "Person" } });

      const logout = await app.inject({ method: "POST", url: "/api/auth/logout", headers: { cookie: sessionCookie } });
      expect(logout.json()).toEqual({ ok: true });
      expect((await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie: sessionCookie } })).json()).toEqual({
        authenticated: false,
        user: null,
      });
    } finally {
      await app.close();
    }
  });
});
