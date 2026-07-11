import crypto from "node:crypto";
import { jwtVerify, SignJWT } from "jose";
import { config as runtimeConfig } from "../config.js";

const OAUTH_STATE_COOKIE = "ai_council_oauth_state";
const OAUTH_STATE_TTL_SECONDS = 10 * 60;
const JWT_ALGORITHM = "HS256";

export class AuthError extends Error {
  constructor(message, { statusCode = 400, code = "AUTH_FAILED" } = {}) {
    super(message);
    this.name = "AuthError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

function parseCookies(header = "") {
  return Object.fromEntries(
    header
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const separator = part.indexOf("=");
        if (separator < 0) return [part, ""];
        const name = part.slice(0, separator);
        const value = part.slice(separator + 1);
        try {
          return [name, decodeURIComponent(value)];
        } catch {
          return [name, ""];
        }
      }),
  );
}

function timingSafeEqual(left, right) {
  const leftBuffer = Buffer.from(left ?? "");
  const rightBuffer = Buffer.from(right ?? "");
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function normalizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl ?? null,
    regularContext: user.regularContext ?? "",
    auditableContext: user.auditableContext ?? "",
  };
}

function cookieHeader(name, value, { maxAge, expires, secure, sameSite = "Lax", httpOnly = true } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, "Path=/", `SameSite=${sameSite}`];
  if (httpOnly) parts.push("HttpOnly");
  if (secure) parts.push("Secure");
  if (Number.isFinite(maxAge)) parts.push(`Max-Age=${Math.max(0, Math.floor(maxAge))}`);
  if (expires) parts.push(`Expires=${expires.toUTCString()}`);
  return parts.join("; ");
}

function setCookie(reply, value) {
  const current = reply.getHeader("Set-Cookie");
  reply.header("Set-Cookie", current ? [...(Array.isArray(current) ? current : [current]), value] : value);
}

/**
 * Repository contract (implemented by the authenticated Prisma store):
 * - upsertGoogleUser({ googleSubject, email, displayName, avatarUrl }) => User
 * - createAuthSession({ userId, tokenDigest, expiresAt }) => AuthSession
 * - findAuthSessionById(id) => { id, userId, expiresAt, user } | null
 * - deleteAuthSessionById(id) => void
 */
export class AuthService {
  constructor({ repository = null, settings = runtimeConfig, fetchImpl = globalThis.fetch, now = () => new Date() } = {}) {
    this.repository = repository;
    this.settings = settings;
    this.fetch = fetchImpl;
    this.now = now;
  }

  get isConfigured() {
    const settings = this.settings;
    return Boolean(
      this.repository &&
        settings.googleClientId &&
        settings.googleClientSecret &&
        settings.googleOAuthRedirectUri &&
        settings.appOrigin &&
        settings.sessionSecret,
    );
  }

  get appOrigin() {
    try {
      return new URL(this.settings.appOrigin).origin;
    } catch {
      return "http://localhost:5173";
    }
  }

  get cookieOptions() {
    const production = this.settings.env === "production";
    return {
      secure: production,
      sameSite: "Lax",
    };
  }

  sessionDigest(token) {
    return crypto.createHmac("sha256", this.settings.sessionSecret).update(token).digest("hex");
  }

  get signingKey() {
    return new TextEncoder().encode(this.settings.sessionSecret);
  }

  callbackUrl({ accessToken, error } = {}) {
    const url = new URL("/auth/callback", this.appOrigin);
    const fragment = new URLSearchParams();
    if (accessToken) fragment.set("access_token", accessToken);
    if (error) fragment.set("error", error);
    url.hash = fragment.toString();
    return url.toString();
  }

  async issueAccessToken({ userId, sessionId, expiresAt }) {
    return new SignJWT({ sid: sessionId })
      .setProtectedHeader({ alg: JWT_ALGORITHM, typ: "JWT" })
      .setSubject(userId)
      .setIssuedAt()
      .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
      .sign(this.signingKey);
  }

  createAuthorizationUrl(state) {
    const url = new URL(this.settings.googleAuthorizationUrl);
    url.search = new URLSearchParams({
      client_id: this.settings.googleClientId,
      redirect_uri: this.settings.googleOAuthRedirectUri,
      response_type: "code",
      scope: "openid email profile",
      state,
      prompt: "select_account",
    }).toString();
    return url.toString();
  }

  start(reply) {
    if (!this.isConfigured) {
      throw new AuthError("Google login is not configured on this server.", {
        statusCode: 503,
        code: "AUTH_UNAVAILABLE",
      });
    }

    const state = crypto.randomBytes(32).toString("base64url");
    setCookie(
      reply,
      cookieHeader(OAUTH_STATE_COOKIE, state, {
        maxAge: OAUTH_STATE_TTL_SECONDS,
        ...this.cookieOptions,
      }),
    );
    reply.redirect(this.createAuthorizationUrl(state));
  }

  async complete({ code, state, request, reply }) {
    if (!this.isConfigured) {
      throw new AuthError("Google login is not configured on this server.", {
        statusCode: 503,
        code: "AUTH_UNAVAILABLE",
      });
    }

    const cookies = parseCookies(request.headers.cookie);
    setCookie(
      reply,
      cookieHeader(OAUTH_STATE_COOKIE, "", {
        maxAge: 0,
        expires: new Date(0),
        ...this.cookieOptions,
      }),
    );

    if (!code || !state || !timingSafeEqual(state, cookies[OAUTH_STATE_COOKIE])) {
      throw new AuthError("Google sign-in could not be verified.", { code: "INVALID_OAUTH_STATE" });
    }

    const tokenResponse = await this.fetch(this.settings.googleTokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: this.settings.googleClientId,
        client_secret: this.settings.googleClientSecret,
        redirect_uri: this.settings.googleOAuthRedirectUri,
        grant_type: "authorization_code",
      }),
    });
    const tokenPayload = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || typeof tokenPayload.access_token !== "string") {
      throw new AuthError("Google sign-in could not be completed.", { statusCode: 502, code: "TOKEN_EXCHANGE_FAILED" });
    }

    const profileResponse = await this.fetch(this.settings.googleUserInfoUrl, {
      headers: { Authorization: `Bearer ${tokenPayload.access_token}` },
    });
    const profile = await profileResponse.json().catch(() => ({}));
    if (
      !profileResponse.ok ||
      typeof profile.sub !== "string" ||
      typeof profile.email !== "string" ||
      profile.email_verified === false
    ) {
      throw new AuthError("Google did not return a verified account profile.", {
        statusCode: 502,
        code: "PROFILE_LOOKUP_FAILED",
      });
    }

    const user = await this.repository.upsertGoogleUser({
      googleSubject: profile.sub,
      email: profile.email,
      displayName: typeof profile.name === "string" ? profile.name : profile.email,
      avatarUrl: typeof profile.picture === "string" ? profile.picture : null,
    });
    const sessionId = crypto.randomUUID();
    const expiresAt = new Date(this.now().getTime() + this.settings.authSessionDays * 24 * 60 * 60 * 1000);
    await this.repository.createAuthSession({
      id: sessionId,
      userId: user.id,
      tokenDigest: this.sessionDigest(sessionId),
      expiresAt,
    });
    const accessToken = await this.issueAccessToken({ userId: user.id, sessionId, expiresAt });
    return { user: normalizeUser(user), accessToken };
  }

  async resolveRequestAuth(request) {
    if (!this.isConfigured) return null;
    const token = this.requestAccessToken(request);
    if (!token) return null;

    try {
      const { payload } = await jwtVerify(token, this.signingKey, { algorithms: [JWT_ALGORITHM] });
      if (typeof payload.sub !== "string" || typeof payload.sid !== "string") return null;
      const session = await this.repository.findAuthSessionById(payload.sid);
      if (
        !session ||
        session.id !== payload.sid ||
        session.userId !== payload.sub ||
        session.user?.id !== payload.sub ||
        new Date(session.expiresAt) <= this.now()
      ) {
        return null;
      }
      return normalizeUser(session.user);
    } catch {
      return null;
    }
  }

  requestAccessToken(request) {
    const authorization = request.headers.authorization ?? "";
    const match = authorization.match(/^Bearer\s+(.+)$/i);
    if (match) return match[1].trim();
    const isEventStream = request.method === "GET" && request.routeOptions?.url === "/api/discussions/:id/events";
    return isEventStream && typeof request.query?.access_token === "string" ? request.query.access_token : "";
  }

  async logout(request) {
    if (!this.isConfigured) return;
    const token = this.requestAccessToken(request);
    if (!token) return;
    try {
      const { payload } = await jwtVerify(token, this.signingKey, { algorithms: [JWT_ALGORITHM] });
      if (typeof payload.sid === "string") await this.repository.deleteAuthSessionById(payload.sid);
    } catch {
      // Invalid and expired tokens are already logged out from the client's perspective.
    }
  }
}
