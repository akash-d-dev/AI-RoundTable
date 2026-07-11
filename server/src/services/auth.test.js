import { describe, expect, it } from "vitest";
import { AuthService } from "./auth.js";

function createHarness() {
  const user = { id: "user-1", email: "person@example.test", displayName: "Person" };
  const expiresAt = new Date(Date.now() + 60_000);
  const session = { id: "session-1", userId: user.id, user, expiresAt };
  const repository = {
    findAuthSessionById: async (id) => id === session.id ? session : null,
    deleteAuthSessionById: async () => {},
  };
  const service = new AuthService({
    repository,
    settings: {
      appOrigin: "http://localhost:5173",
      googleClientId: "client-id",
      googleClientSecret: "client-secret",
      googleOAuthRedirectUri: "http://localhost:3000/api/auth/google/callback",
      sessionSecret: "test-session-secret",
    },
  });
  return { service, session, user, expiresAt };
}

describe("AuthService JWT authentication", () => {
  it("issues and resolves a signed Bearer token", async () => {
    const { service, session, user, expiresAt } = createHarness();
    const token = await service.issueAccessToken({ userId: user.id, sessionId: session.id, expiresAt });
    const resolved = await service.resolveRequestAuth({
      method: "GET",
      headers: { authorization: `Bearer ${token}` },
      routeOptions: { url: "/api/auth/me" },
      query: {},
    });
    expect(resolved).toMatchObject({ id: user.id, email: user.email });
  });

  it("rejects tampered tokens and mismatched session subjects", async () => {
    const { service, session, expiresAt } = createHarness();
    const token = await service.issueAccessToken({ userId: "other-user", sessionId: session.id, expiresAt });
    const request = {
      method: "GET",
      headers: { authorization: `Bearer ${token}` },
      routeOptions: { url: "/api/auth/me" },
      query: {},
    };
    expect(await service.resolveRequestAuth(request)).toBeNull();
    request.headers.authorization = `Bearer ${token.slice(0, -1)}x`;
    expect(await service.resolveRequestAuth(request)).toBeNull();
  });

  it("rejects expired JWTs", async () => {
    const { service, session, user } = createHarness();
    const token = await service.issueAccessToken({
      userId: user.id,
      sessionId: session.id,
      expiresAt: new Date(Date.now() - 1_000),
    });
    expect(await service.resolveRequestAuth({
      method: "GET",
      headers: { authorization: `Bearer ${token}` },
      routeOptions: { url: "/api/auth/me" },
      query: {},
    })).toBeNull();
  });

  it("accepts query tokens only for discussion event streams", async () => {
    const { service, session, user, expiresAt } = createHarness();
    const token = await service.issueAccessToken({ userId: user.id, sessionId: session.id, expiresAt });
    const eventRequest = {
      method: "GET",
      headers: {},
      routeOptions: { url: "/api/discussions/:id/events" },
      query: { access_token: token },
    };
    expect(await service.resolveRequestAuth(eventRequest)).toMatchObject({ id: user.id });
    eventRequest.routeOptions.url = "/api/auth/me";
    expect(await service.resolveRequestAuth(eventRequest)).toBeNull();
  });
});
