import crypto from "node:crypto";
import { config as runtimeConfig } from "../config.js";

const OAUTH_STATE_COOKIE = "ai_council_oauth_state";
const SESSION_COOKIE = "ai_council_session";
const OAUTH_STATE_TTL_SECONDS = 10 * 60;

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

function popupPage({ ok, origin, message, user }) {
  const event = JSON.stringify({
    type: "ai-council:auth",
    ok,
    ...(message ? { message } : {}),
    ...(user ? { user } : {}),
  }).replaceAll("<", "\\u003c");
  const targetOrigin = JSON.stringify(origin).replaceAll("<", "\\u003c");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${ok ? "Signed in" : "Sign in failed"}</title></head><body><script>const event=${event};console.info("[auth-popup] callback",{ok:event.ok,openerPresent:Boolean(window.opener)});window.opener?.postMessage(event,${targetOrigin});const channel="BroadcastChannel"in window?new BroadcastChannel("ai-council:auth:v1"):null;channel?.postMessage(event);try{localStorage.setItem("ai-council:auth:event:v1",JSON.stringify({type:event.type,ok:event.ok,message:event.message,nonce:Date.now()}))}catch{}setTimeout(()=>{channel?.close();window.close()},250);</script><p>${ok ? "Signed in. You can close this window." : "Sign in failed. You can close this window."}</p></body></html>`;
}

/**
 * Repository contract (implemented by the authenticated Prisma store):
 * - upsertGoogleUser({ googleSubject, email, displayName, avatarUrl }) => User
 * - createAuthSession({ userId, tokenDigest, expiresAt }) => AuthSession
 * - findAuthSessionByTokenDigest(tokenDigest) => { id, expiresAt, user } | null
 * - deleteAuthSessionByTokenDigest(tokenDigest) => void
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

  get popupOrigin() {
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
      sameSite: production ? "None" : "Lax",
    };
  }

  sessionDigest(token) {
    return crypto.createHmac("sha256", this.settings.sessionSecret).update(token).digest("hex");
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
    const token = crypto.randomBytes(32).toString("base64url");
    const expiresAt = new Date(this.now().getTime() + this.settings.authSessionDays * 24 * 60 * 60 * 1000);
    await this.repository.createAuthSession({
      userId: user.id,
      tokenDigest: this.sessionDigest(token),
      expiresAt,
    });

    setCookie(
      reply,
      cookieHeader(SESSION_COOKIE, token, {
        maxAge: this.settings.authSessionDays * 24 * 60 * 60,
        expires: expiresAt,
        ...this.cookieOptions,
      }),
    );
    return normalizeUser(user);
  }

  async resolveRequestAuth(request) {
    if (!this.isConfigured) return null;
    const token = parseCookies(request.headers.cookie)[SESSION_COOKIE];
    if (!token) return null;

    const session = await this.repository.findAuthSessionByTokenDigest(this.sessionDigest(token));
    if (!session || new Date(session.expiresAt) <= this.now()) return null;
    return normalizeUser(session.user);
  }

  async logout(request, reply) {
    const token = parseCookies(request.headers.cookie)[SESSION_COOKIE];
    if (this.isConfigured && token) {
      await this.repository.deleteAuthSessionByTokenDigest(this.sessionDigest(token));
    }
    setCookie(
      reply,
      cookieHeader(SESSION_COOKIE, "", {
        maxAge: 0,
        expires: new Date(0),
        ...this.cookieOptions,
      }),
    );
  }
}

export function authPopupResponse(reply, { ok, authService, message, user }) {
  return reply
    .header("Cache-Control", "no-store")
    // The callback is a deliberately tiny, same-origin popup document. It needs
    // an inline script solely to notify and close its opener; the main app keeps
    // Helmet's stricter CSP.
    .header("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; base-uri 'none'")
    .type("text/html; charset=utf-8")
    .send(popupPage({ ok, origin: authService.popupOrigin, message, user }));
}
