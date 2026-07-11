# AI Council Agent Onboarding

This is the working guide for agents joining the AI Council codebase. Read this file before changing the project, then use `README.md` for environment and deployment details.

## Product

AI Council is a multi-model discussion app built on Mesh API. A user asks one question, selected models respond independently, debate or critique each other over multiple rounds, and an organizer produces the final result.

There are two immutable conversation modes:

| Mode | Purpose | Output |
| --- | --- | --- |
| Regular | Natural, opinionated multi-model debate | Free-form model messages and one short plain summary |
| Auditable | Structured decision analysis | JSON claim payloads and a source-linked decision brief |

Regular prompts use real model names and previous prose. Auditable prompts retain structured claims, turn IDs, critique fields, and organizer provenance validation.

## Current Product State

### Frontend implemented

- A single-page React chat interface at `/`.
- Regular and Auditable mode tabs with separate in-page state.
- Curated model selection and configurable rounds.
- Editable shared context.
- Mesh-hit estimate based on models, rounds, and organizer usage.
- Continuous exchanges within a conversation, including prior model context.
- Token-level Regular response and summary streaming through Server-Sent Events with polling fallback.
- Auditable responding indicators followed by atomic structured cards.
- Per-round collapse controls and a mode-specific collapse-all control.
- Auto-growing message composer, Enter-to-send, Shift+Enter newline, immediate Stop, and a 2,000-character input cap.
- Markdown rendering for model responses.
- Tools modal with mode-specific Internet access state.
- Google OAuth full-page redirect login, profile display, and logout.
- JWT access tokens stored by the SPA and sent through Bearer authentication.
- Guest chat state is React-only. It is not written to local storage and disappears after refresh.
- Signed-in UI currently restores only the latest Regular or Auditable conversation.

### Backend implemented

- Fastify REST API and production static frontend serving.
- Google OAuth authorization-code flow.
- HS256 JWT access tokens signed with `SESSION_SECRET`.
- Revocable server-side `AuthSession` rows remain stored in PostgreSQL.
- Google access and refresh tokens are not retained.
- Owner-scoped persistent users, sessions, conversations, discussions, turns, events, and briefs.
- Transient `MemoryStore` for guest conversations.
- Persistent `PrismaStore` for signed-in conversations and guest quota accounting.
- Regular and Auditable prompt/orchestration branches.
- Mesh Compare for round-zero fan-out when tools are disabled.
- Mesh Chat Completions for later rounds and organizer output.
- Optional Tavily-backed `internet_search` tool calling for signed-in runs.
- Maximum two Internet searches per model completion.
- Persistent Stop semantics that retain the exchange, completed turns, and visible partial Regular turns without aborted-turn error cards.
- Conversation continuation context with recent raw exchanges and bounded rolling memory.
- Structured Auditable organizer output with citation/provenance validation.
- Plain-language Regular organizer summary.
- Access API, multi-chat history API, atomic first-send API, and owner-scoped chat deletion.
- Anonymous lifetime allowance of 10 logical Mesh hits per hashed IP.
- Guest access restricted to Regular mode without Internet search.
- Atomic PostgreSQL quota reservation so concurrent requests cannot exceed the allowance.

### Intentionally pending frontend work

The backend is ready, but the following UI is not implemented yet:

- Default guests into Regular mode.
- Visually lock Auditable and Internet tools for guests.
- Open Google login when a guest selects Auditable.
- Fetch and display `GET /api/access` quota/capabilities.
- Signed-in left sidebar containing all saved chats.
- New Chat button and sidebar selection/deletion.
- Switch first-send UI from the legacy two-request flow to `POST /api/conversations/start`.
- Use paginated `GET /api/conversations` instead of restoring only the latest conversation per mode.

Until that UI phase is completed, the current frontend can display backend `LOGIN_REQUIRED` or quota errors directly.

## Stack

### Client

- React 19
- Vite 7
- Tailwind CSS 3 with PostCSS and Autoprefixer
- `react-markdown`
- Native `fetch`, `EventSource`, and React state

There is no frontend router or global state library. `client/src/App.jsx` renders `ChatPage` directly.

### Server

- Node.js 22+
- Fastify 5
- Zod shared request contracts
- Mesh API Node SDK
- Tavily Search API
- Server-Sent Events
- `@fastify/helmet`, CORS, static serving, and rate limiting

### Persistence and tests

- PostgreSQL
- Prisma 7 with the PostgreSQL adapter and `pg`
- Vitest for unit and integration tests
- Playwright for browser E2E tests
- Railway production deployment

## Architecture

```text
React ChatPage
  -> /api auth, access, conversation, discussion endpoints
  -> Fastify request authentication
  -> access and guest quota admission
  -> MemoryStore for guests OR PrismaStore for signed-in users
  -> DiscussionOrchestrator
  -> MeshGateway
       -> streaming Mesh Compare for independent round zero
       -> streaming Mesh Chat Completions for debate/critique/organizer
       -> optional Tavily internet_search tool loop
  -> turns/events/brief
  -> SSE and snapshot refresh back to React
```

`Conversation` is one chat thread. `Discussion` is one submitted user message and its complete multi-round run. A conversation therefore contains ordered Discussion exchanges.

## Access Rules

| Actor | Regular | Auditable | Internet | Storage | Mesh quota |
| --- | --- | --- | --- | --- | --- |
| Guest | Allowed | Login required | Login required | Server memory only | 10 lifetime logical hits per IP |
| Signed in | Allowed | Allowed | Allowed | PostgreSQL | Unlimited for now |

Logical Mesh-hit cost is:

```text
model count + (model count × configured rounds) + 1 organizer
```

The default three-model, two-round run costs 10 hits. Guest quota is reserved before orchestration starts. Accepted runs remain charged after cancellation or provider/model failure. A reservation is refunded only if scheduling fails before any run is started.

Guest IP handling:

- Railway production reads a validated `X-Real-IP` value.
- Local/test mode uses the socket address.
- `X-Forwarded-For` is ignored for quota identity.
- IPv4-mapped IPv6 becomes IPv4.
- IPv6 addresses are grouped by `/64`.
- Only an HMAC hash is stored; raw IPs are not persisted or logged.

## Authentication Flow

1. The frontend saves its return path and navigates to `/api/auth/google`.
2. Google returns an authorization code to `/api/auth/google/callback`.
3. The server validates OAuth state, exchanges the code, and fetches the verified profile.
4. The server upserts the user and creates a revocable `AuthSession` row.
5. The server signs an HS256 JWT containing the user id, session id, and expiry.
6. The server redirects to the SPA callback with the JWT in the URL fragment.
7. The SPA stores the JWT in local storage and removes the callback fragment.
8. Later API requests use `Authorization: Bearer`, while EventSource uses the token query parameter.
9. Logout deletes the database session and clears the local token.

Guest chats are not migrated into an account after login.

## Main APIs

### Public/auth

- `GET /api/models` — curated model list.
- `GET /api/auth/me` — current authenticated user or `null`.
- `GET /api/auth/google` — start Google login.
- `GET /api/auth/google/callback` - OAuth callback and SPA redirect.
- `POST /api/auth/logout` — remove the session.
- `GET /api/access` — allowed modes, tools, and guest quota state.

### Conversations

- `POST /api/conversations/start` — atomically create a conversation and first exchange. This is the preferred future UI endpoint.
- `GET /api/conversations` — signed-in cursor-paginated non-empty chat history; accepts `mode`, `cursor`, and `limit`.
- `POST /api/conversations` — legacy blank conversation creation retained for the current frontend.
- `GET /api/conversations/:id` — full owner-scoped snapshot.
- `POST /api/conversations/:id/exchanges` — add a follow-up message.
- `GET /api/conversations/active/:mode` — legacy latest-per-mode restore endpoint.
- `DELETE /api/conversations/:id` — delete an owned saved chat.

History rows contain `id`, `mode`, an 80-character title derived from the first question, `updatedAt`, `exchangeCount`, and `latestStatus`. Empty conversations are excluded. Pagination uses an opaque `updatedAt + id` cursor.

### Discussions

- `POST /api/discussions` — legacy standalone run.
- `GET /api/discussions/:id` — discussion snapshot.
- `GET /api/discussions/:id/events` — SSE stream.
- `POST /api/discussions/:id/cancel` - stop and retain a running exchange.
- `DELETE /api/discussions/:id` — delete a discussion.

Important structured errors:

- `401 LOGIN_REQUIRED`
- `429 GUEST_MESH_QUOTA_EXCEEDED`
- `503 GUEST_QUOTA_UNAVAILABLE`

## Repository Map

```text
client/src/
  features/auth/       OAuth callback and JWT storage handoff
  features/chat/       Main chat page, navbar, thread, composer, tools
  features/brief/      Auditable decision brief
  features/room/       Turn cards and room rendering
  lib/api.js           Browser API client and SSE setup
  styles.css           Global/Tailwind component styling

server/src/
  app.js               Fastify construction, middleware, API registration, static serving
  server.js            Runtime dependency wiring and process startup
  config.js            Environment configuration
  routes/              Auth, access, conversation, discussion, SSE routes
  services/            Orchestration, Mesh, organizer, tools, quota, history, auth
  prompts/             Regular and Auditable participant/organizer prompts
  db/                  MemoryStore, PrismaStore, Prisma client, history helpers

shared/
  contracts.js         Zod API contracts, models, limits, Mesh-hit estimate
  conversation-context.js

prisma/
  schema.prisma
  migrations/

tests/e2e/
  discussion.spec.js
```

## Data Model

- `User` — Google subject, email, display name, avatar.
- `AuthSession` — HMAC token digest and expiry.
- `Conversation` — owner, immutable mode, base context, rolling memory, timestamps.
- `Discussion` — one question/exchange, selected models, rounds, tools, status, expiry.
- `Turn` — model response, alias, round, phase, payload, latency, status/error.
- `DiscussionEvent` — persisted SSE event.
- `Brief` — final Regular or Auditable organizer payload.
- `GuestMeshUsage` — hashed IP and lifetime logical Mesh hits used.

Authenticated conversations have no automatic expiry. Guest conversations expire from memory and cannot be restored after a browser refresh. Guest quota is persistent and independent of guest chat storage.

## Environment

Start with `.env.example`. Important variables:

```text
MESHAPI_API_KEY
MESH_BASE_URL
MESH_COMPARE_DEMO
MESH_FAKE
ORGANIZER_MODEL
TAVILY_API_KEY
VITE_API_BASE_URL
DATABASE_URL
DIRECT_URL
APP_ORIGIN
GOOGLE_CLIENT_ID
GOOGLE_CLIENT_SECRET
GOOGLE_OAUTH_REDIRECT_URI
SESSION_SECRET
AUTH_SESSION_DAYS
GUEST_MESH_HIT_LIMIT
GUEST_IP_HASH_SECRET
CLIENT_IP_SOURCE
RATE_LIMIT_MAX
```

Use `CLIENT_IP_SOURCE=socket` locally and `CLIENT_IP_SOURCE=railway` on Railway. `GUEST_IP_HASH_SECRET` must be an independent server-only secret. Rotating it resets guest quota identities.

### Mesh Compare diagnostic mode

`npm run dev:demo` enables the bounded hackathon diagnostic mode.
It uses real Mesh Compare requests for initial turns, later turns, and organizer completions.
The mode is visibly labeled in the client and may still create billable model usage.
Signed-in Internet access remains available through server-supplied search evidence because Compare does not expose the normal chat tool-call contract.
Standard startup does not enable this behavior.

## Local Workflow

```bash
npm install
cp .env.example .env
MESH_FAKE=true npm run dev
```

Open `http://localhost:5173`. Vite and Fastify run as separate services; the frontend calls `VITE_API_BASE_URL`.

Useful commands:

```bash
npm test
npm run test:e2e
npm run build
npm run db:generate
npm run db:migrate
npm run db:deploy
npm run db:studio
LIVE_MESH_SMOKE=true npm run smoke:mesh
```

`MESH_FAKE=true` is the default choice for deterministic local and E2E work. Live Mesh smoke tests cost real API usage and must remain opt-in.

Railway runs `prisma migrate deploy` before `npm start`, so committed migrations apply during deployment.

## Tests

Tests are colocated or grouped by subsystem:

- Shared contracts and context limits.
- Regular/Auditable prompts and organizer behavior.
- Mesh tool-calling and Tavily normalization.
- OAuth state, JWT Bearer authentication, session revocation, and redirect callback handling.
- IP normalization, HMAC identity, quota boundaries, concurrency, and storage failure.
- Guest mode/tool gates and structured errors.
- Conversation first-send rollback, history pagination, ownership, and deletion.
- Cancellation, SSE, model roster changes, and conversation continuation.
- Playwright coverage for current frontend behavior.

Before handing off changes, run:

```bash
npx prisma validate
npm test
npm run build
npm run test:e2e
git diff --check
```

## Engineering Invariants

- Never expose Mesh, Tavily, Google secret, session, database, or IP-hash secrets to the browser.
- Never persist or log raw guest IP addresses.
- Guest inference must fail closed if trusted IP identity or quota storage is unavailable.
- Enforce guest access on the backend even after the UI adds visual locks.
- Never partially start a guest debate when the full logical cost does not fit its quota.
- Preserve Auditable claim IDs and organizer provenance validation.
- Regular turns remain free prose; do not force them through the Auditable JSON schema.
- A conversation's mode is immutable.
- All saved history reads, writes, SSE streams, cancellation, and deletion must remain owner-scoped.
- Do not create an empty saved chat from the future New Chat button. Create it on first Send.
- Do not add browser persistence for guest chat, collapse, or tool state without an explicit product decision.
- Do not weaken existing request limits: question 2,000 characters, context 16,000, 2–5 models, and 1–10 rounds.
- Keep fake Mesh deterministic and live Mesh tests opt-in.

## Next Recommended Work

The next phase is frontend-only wiring around the backend that now exists:

1. Fetch `/api/access` on load and after login/logout.
2. Default guests to Regular.
3. Lock Auditable and Internet for guests and open Google login when selected.
4. Add the signed-in history sidebar using `GET /api/conversations`.
5. Make New Chat a local reset.
6. Send the first message through `POST /api/conversations/start`.
7. Open sidebar chats through `GET /api/conversations/:id` and delete through `DELETE /api/conversations/:id`.
8. Add authenticated sidebar/login-gate E2E coverage.
