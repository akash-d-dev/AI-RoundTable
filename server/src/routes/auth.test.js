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
      sessions.set(input.id, { ...input, user: users.get(input.userId) });
    },
    async findAuthSessionById(id) {
      return sessions.get(id) ?? null;
    },
    async deleteAuthSessionById(id) {
      sessions.delete(id);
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
      expect(login.statusCode).toBe(302);
      expect(login.headers.location).toContain("http://localhost:5173/auth/callback#error=");
      expect(decodeURIComponent(login.headers.location)).toContain("not+configured");
    } finally {
      await app.close();
    }
  });

  it("validates OAuth state, redirects with a JWT fragment, and revokes it on logout", async () => {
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
      expect(callback.statusCode).toBe(302);
      expect(callback.headers["cache-control"]).toBe("no-store");
      const callbackUrl = new URL(callback.headers.location);
      expect(`${callbackUrl.origin}${callbackUrl.pathname}`).toBe("http://localhost:5173/auth/callback");
      const accessToken = new URLSearchParams(callbackUrl.hash.slice(1)).get("access_token");
      expect(accessToken?.split(".")).toHaveLength(3);
      expect(cookieValue(callback.headers["set-cookie"], "ai_council_session")).toBeUndefined();

      const authorization = `Bearer ${accessToken}`;
      const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { authorization } });
      expect(me.json()).toMatchObject({ authenticated: true, user: { email: "person@example.test", displayName: "Person" } });

      const logout = await app.inject({ method: "POST", url: "/api/auth/logout", headers: { authorization } });
      expect(logout.json()).toEqual({ ok: true });
      expect((await app.inject({ method: "GET", url: "/api/auth/me", headers: { authorization } })).json()).toEqual({
        authenticated: false,
        user: null,
      });
    } finally {
      await app.close();
    }
  });
});
