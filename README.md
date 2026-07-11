# Auditable AI Decision Room

Agents and new contributors should begin with [`AGENT.README.md`](AGENT.README.md) for the current architecture, implemented behavior, repository map, and engineering invariants.

Hackathon MVP for [Mesh Hack 2026](https://hack.meshapi.ai/).
Ask one important question, let several Mesh-routed models deliberate, then either inspect an auditable brief or read a concise free-form debate wrap-up.

## Why This Is Different

Regular mode is a free-form council debate.
Models see prior messages under their real names and reply in natural prose before receiving a short plain-language wrap-up.

Auditable mode focuses on auditability.
Every model first answers independently.
Later rounds use anonymized peer turns so models can critique without brand bias.
The final organizer is not allowed to add new reasoning.
Each brief item must cite real turn IDs, and the backend rejects unsupported organizer claims.

## Features

- React and Vite frontend with setup, live room, transcript, and brief views.
- Fastify backend with a single visible Mesh gateway.
- Mesh Compare API for independent round-zero fan-out.
- Mode-aware Mesh Chat Completions for free-form debates or structured critiques and synthesis.
- Optional Internet search through Tavily when enabled from the Tools picker.
- Token-level Server-Sent Events for Regular responses, Compare fan-out, and summaries, with reconnect recovery.
- Session-only in-memory chats that are discarded on page refresh or server restart until login is available.
- Persistent Stop behavior that retains user messages, completed turns, and visible partial Regular responses.
- Partial model failures, prompt size caps, model caps, round caps, and rate limits.

## Mesh Call Paths

All inference routes through `server/src/services/mesh-client.js`.
Round zero streams `client.compare.create()` with `skip_comparison: true`.
Later rounds and the organizer stream `client.chat.completions.create()`.
Regular uses plain text throughout.
Auditable uses JSON turn payloads and a structured organizer response.
No Mesh key is ever sent to the browser.

## Local Setup

Use Node 22.
The repo includes `.node-version` for compatible runtimes.

```bash
npm install
cp .env.example .env
```

Set `MESHAPI_API_KEY` in `.env`.
Set `TAVILY_API_KEY` to enable Internet search for a discussion.
For no-cost local UI testing, run with fake Mesh:

```bash
MESH_FAKE=true npm run dev
```

For real Mesh calls:

```bash
npm run dev
```

Open `http://localhost:5173`.

## Google Login and Saved Chats

The app is fully usable as a guest: guest chats live only in the current page and disappear on refresh. Google login is optional; when it is configured, signed-in users can restore their saved Regular and Auditable conversations.

Create a Google OAuth **Web application** client and add these authorized redirect URIs:

```text
http://localhost:3000/api/auth/google/callback
https://<app-host>/api/auth/google/callback
```

Then configure the server:

```bash
APP_ORIGIN=http://localhost:5173
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GOOGLE_OAUTH_REDIRECT_URI=http://localhost:3000/api/auth/google/callback
SESSION_SECRET=<long-random-secret>
AUTH_SESSION_DAYS=30
```

Google uses the `openid`, `email`, and `profile` scopes. The server stores only a hashed, opaque session token; Google access and refresh tokens are never saved. With the Google variables unset, the server continues to run in guest-only mode and reports that login is unavailable.

Anonymous Regular-mode requests use a lifetime logical Mesh-hit allowance keyed by a one-way HMAC of the client IP. Configure a separate secret for this identity hash; never reuse or expose it to the browser:

```bash
GUEST_MESH_HIT_LIMIT=10
GUEST_IP_HASH_SECRET=<independent-long-random-secret>
CLIENT_IP_SOURCE=socket
```

Use `CLIENT_IP_SOURCE=railway` in Railway production. In that mode the server accepts only Railway's validated `X-Real-IP` value and ignores `X-Forwarded-For`. Local and test environments use the connection socket address. Rotating `GUEST_IP_HASH_SECRET` resets anonymous quota identities.

The backend exposes the access and history primitives used by the upcoming login-gated UI:

- `GET /api/access` returns allowed modes, tools, and remaining guest Mesh hits.
- `POST /api/conversations/start` creates a chat and its first exchange together.
- `GET /api/conversations` lists the signed-in user's non-empty chats with cursor pagination.
- `DELETE /api/conversations/:id` removes one owned saved chat.

Anonymous requests may start only Regular discussions without Internet search. Auditable or Internet-enabled requests return `LOGIN_REQUIRED`; exhausted guest allowance returns `GUEST_MESH_QUOTA_EXCEEDED`. Signed-in users bypass the guest allowance.

## PostgreSQL Support

Signed-in chat persistence requires PostgreSQL. Guests never write chat records to PostgreSQL.

Configure these URLs for signed-in chat persistence:

```bash
DATABASE_URL=postgresql://...pooler...:6543/postgres?pgbouncer=true
DIRECT_URL=postgresql://...pooler...:5432/postgres
```

`DATABASE_URL` is the transaction pooler for runtime queries.
`DIRECT_URL` is the session pooler for Prisma migrations.

```bash
npm run db:generate
npm run db:migrate
```

On Render, use the start command:

```bash
npm start
```

## Tests

```bash
npm test
npm run build
npm run test:e2e
```

Run an opt-in paid Mesh smoke test:

```bash
LIVE_MESH_SMOKE=true npm run smoke:mesh
```

## Mesh Compare Diagnostic Mode

Use this mode only to reproduce and document the Mesh Compare billing discrepancy.
It routes initial turns, later turns, and organizer completions through `POST /v1/chat/compare`.
The responses are real model responses and Mesh may still bill every underlying model call.
Internet access remains available for signed-in users.
Because Compare does not support the chat tool-call contract, the server fetches bounded search results and supplies them to each Compare completion as evidence context.
Auditable responses rely on prompt-enforced JSON because Compare does not expose the normal structured-output contract used by Chat Completions.
Do not combine this mode with `MESH_FAKE=true`.

```bash
npm run dev:demo
```

For a production build, use either `npm run start:demo` or `npm start -- --demo`.
Normal `npm run dev` and `npm start` continue using Chat Completions after round zero.

Run the bounded live reproduction separately:

```bash
npm run test:mesh-compare-rounds
```

## Railway Deploy

Create a Railway project.
Add these variables:

```bash
MESHAPI_API_KEY=rsk_your_key_here
TAVILY_API_KEY=tvly_your_key_here
NODE_ENV=production
ORGANIZER_MODEL=anthropic/claude-haiku-4.5
```

Railway uses `railway.json`.
The production server serves the built Vite app and Fastify API from one origin.

## Demo Script

1. Start a room with the seeded hackathon MVP question.
2. Point out the Mesh badge and estimated call count.
3. In Regular, show the free-form debate and its short final wrap-up.
4. In Auditable, show round zero independent positions and critique turns.
5. Open the final brief and click citations to jump to exact source turns.
6. Explain that consensus is not treated as truth, because unsupported organizer claims are rejected.

## Limitations

Internet search is optional and requires a server-side Tavily API key.
It labels model claims as assertions, not verified facts.
It does not perform web research or document RAG yet.
It intentionally avoids confidence scores because agreement can hide lost evidence.
# AI-RoundTable
