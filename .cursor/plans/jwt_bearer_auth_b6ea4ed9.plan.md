---
name: JWT Bearer Auth
overview: "Replace cross-site session cookies with HS256 JWTs stored in localStorage and sent as `Authorization: Bearer`. Keep existing `AuthSession` rows for logout/revoke. Switch Google login to a full-page redirect so Brave cannot strip the credential."
todos:
  - id: server-jwt
    content: Add jose JWT issue/verify; AuthService Bearer resolve + redirect callback; findAuthSessionById
    status: pending
  - id: client-token
    content: auth-token storage, api.js Bearer + SSE query, /auth/callback route
    status: pending
  - id: login-redirect
    content: Replace ChatPage popup login with full-page redirect; remove dead popup poll path
    status: pending
  - id: tests-docs
    content: Update auth/api/e2e tests and .env.example notes
    status: pending
isProject: false
---

# JWT Bearer Auth (cookie replacement)

## Why this fixes Brave

Cookie auth fails because client and API are different sites on `onrender.com` (PSL). JWT in `localStorage` + `Authorization` header is first-party to the SPA and is not subject to third-party cookie blocking.

## Locked decisions

- **Delivery:** full-page redirect (not popup). Flow: app -> API `/api/auth/google` -> Google -> API callback -> redirect to `${APP_ORIGIN}/auth/callback#access_token=<jwt>`. Fragment keeps the token out of server/proxy logs.
- **Token shape:** HS256 JWT signed with existing `SESSION_SECRET` (`sub` = user id, `sid` = `AuthSession.id`, `exp`). Use [`jose`](https://github.com/panva/jose) (add dependency).
- **Revoke:** keep [`AuthSession`](prisma/schema.prisma) as-is. Each request verifies JWT, then loads session by `sid` and checks `expiresAt`. Logout deletes the row + clears localStorage. **No Prisma migration** - table already matches.
- **Cookie:** drop session cookie entirely. Keep short-lived OAuth `state` cookie only during the Google round-trip (set/read while browser is on the API origin, so Brave is fine).

```mermaid
sequenceDiagram
  participant App as SPA_client
  participant API as Fastify_API
  participant Google as Google_OAuth
  App->>App: sessionStorage.returnTo
  App->>API: location.assign /api/auth/google
  API->>Google: redirect with state cookie
  Google->>API: /api/auth/google/callback
  API->>API: upsert user, AuthSession, sign JWT
  API->>App: 302 /auth/callback#access_token=JWT
  App->>App: localStorage set, clear hash
  App->>API: fetch with Authorization Bearer
```

## Server changes

### [`server/src/services/auth.js`](server/src/services/auth.js)

- After OAuth `complete`: create `AuthSession`, sign JWT, **redirect** to app callback with `#access_token=...` (replace HTML `postMessage` popup page for success path).
- Failure: redirect to `${APP_ORIGIN}/auth/callback#error=...` or show simple error page with link back.
- `resolveRequestAuth(request)`:
  1. Read `Authorization: Bearer <jwt>` (and for SSE only, `?access_token=`).
  2. Verify signature + `exp`.
  3. `findAuthSessionById(sid)` (add thin repo method next to existing digest helpers) + ensure not expired + load user.
- `logout`: require Bearer, delete session by `sid`, no cookie clearing for session.
- Remove `SESSION_COOKIE` set/clear and production `SameSite=None` session cookie path.

### [`server/src/db/prisma-store.js`](server/src/db/prisma-store.js)

- Add `findAuthSessionById(id)` (session + user). Keep digest helpers if still used for cleanup, or leave unused cleanup as-is.

### [`server/src/routes/auth.js`](server/src/routes/auth.js) + [`server/src/app.js`](server/src/app.js)

- Wire redirect responses; keep `/auth/me`, `/auth/logout`.
- CORS stays `credentials: true` (harmless); auth no longer depends on cookies.

### [`server/src/routes/discussions.js`](server/src/routes/discussions.js)

- `/discussions/:id/events`: accept `access_token` query as Bearer equivalent (EventSource cannot set headers). Do not log the raw token.

### [`server/src/config.js`](server/src/config.js) / [`.env.example`](.env.example)

- Document JWT + redirect; `SESSION_SECRET` remains the signing key. No new env vars required.

## Client changes

### New [`client/src/lib/auth-token.js`](client/src/lib/auth-token.js)

- `getAccessToken` / `setAccessToken` / `clearAccessToken` against `localStorage` key `ai-council:access-token:v1`.

### [`client/src/lib/api.js`](client/src/lib/api.js)

- `apiFetch`: attach `Authorization: Bearer ${token}` when present; keep `credentials: "include"` only if guest cookie still used later - guest uses IP, not auth cookie, so Bearer alone is enough for signed-in.
- `openDiscussionEvents`: append `access_token` query when token exists.
- `logout`: POST then `clearAccessToken`.

### [`client/src/App.jsx`](client/src/App.jsx) + small callback page

- Route `/auth/callback`: read hash `access_token` (or `error`), store token, `history.replace` to `sessionStorage.returnTo` or `/regular`, then render `ChatPage` (or hard navigate so bootstrap runs with token).

### [`client/src/features/chat/ChatPage.jsx`](client/src/features/chat/ChatPage.jsx)

- Replace popup/`startLogin` polling/BroadcastChannel path with:
  - `sessionStorage.setItem("ai-council:auth:return-to", pathname)`
  - `window.location.assign(apiUrl("/api/auth/google"))`
- On bootstrap, if token present, `/auth/me` + `/access` as today.
- `signOut`: API logout + clear token + guest mode.
- Remove (or gut) popup-only helpers usage: [`auth-popup.js`](client/src/features/chat/auth-popup.js) polling/COOP logic no longer needed for login; delete dead code and debug poll flood path.

### Tests

- Update [`server/src/routes/auth.test.js`](server/src/routes/auth.test.js): expect redirect + JWT; `/me` with `Authorization` header.
- Update [`client/src/lib/api.test.js`](client/src/lib/api.test.js): expect Bearer header when token set.
- Rewrite e2e popup test in [`tests/e2e/discussion.spec.js`](tests/e2e/discussion.spec.js) to redirect/callback + localStorage token.
- Unit tests for JWT sign/verify and auth-token storage.

## Deploy / local notes (no code, docs only)

- Google redirect URI unchanged (`.../api/auth/google/callback`).
- Production: users hit API URL for OAuth then bounce to client origin with fragment - works cross-subdomain.
- After deploy, existing cookie sessions are ignored; users sign in once to get a JWT.
- **No `prisma migrate`** - schema unchanged. If you still want a migration artifact, skip it; nothing to apply.

## Out of scope

- Custom domain / same-origin static serve.
- Refresh-token rotation.
- Keeping popup as a parallel path.
