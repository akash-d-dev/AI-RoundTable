# Auditable AI Decision Room

Hackathon MVP for [Mesh Hack 2026](https://hack.meshapi.ai/).
Ask one important question, let several Mesh-routed models deliberate, then inspect a neutral brief backed by exact source turns.

## Why This Is Different

Generic AI council apps already compare and summarize model answers.
This app focuses on auditability.
Every model first answers independently.
Later rounds use anonymized peer turns so models can critique without brand bias.
The final organizer is not allowed to add new reasoning.
Each brief item must cite real turn IDs, and the backend rejects unsupported organizer claims.

## Features

- React and Vite frontend with setup, live room, transcript, and brief views.
- Fastify backend with a single visible Mesh gateway.
- Mesh Compare API for independent round-zero fan-out.
- Mesh Chat Completions for critique rounds and organizer synthesis.
- Server-Sent Events for live progress and reconnect recovery.
- PostgreSQL persistence when `DATABASE_URL` is set.
- In-memory store for local demos and deterministic tests.
- Automatic 24-hour discussion expiry.
- Cancellation, partial model failures, prompt size caps, model caps, round caps, and rate limits.

## Mesh Call Paths

All inference routes through `server/src/services/mesh-client.js`.
Round zero calls `client.compare.create()` with `skip_comparison: true`.
Critique rounds call `client.chat.completions.create()`.
The neutral organizer also calls `client.chat.completions.create()` with structured output.
No Mesh key is ever sent to the browser.

## Local Setup

Use Node 22.
The repo includes `.node-version` for compatible runtimes.

```bash
npm install
cp .env.example .env
```

Set `MESHAPI_API_KEY` in `.env`.
For no-cost local UI testing, run with fake Mesh:

```bash
MESH_FAKE=true npm run dev
```

For real Mesh calls:

```bash
npm run dev
```

Open `http://localhost:5173`.

## PostgreSQL (Prisma + Supabase)

Set both URLs in `.env`:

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

On Render, set the same env vars and use start command:

```bash
npx prisma migrate deploy && npm start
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

## Railway Deploy

Create a Railway project with a PostgreSQL service.
Add these variables:

```bash
MESHAPI_API_KEY=rsk_your_key_here
DATABASE_URL=postgres://...
NODE_ENV=production
ORGANIZER_MODEL=google/gemini-2.5-flash
```

Railway uses `railway.json`.
The production server serves the built Vite app and Fastify API from one origin.

## Demo Script

1. Start a room with the seeded hackathon MVP question.
2. Point out the Mesh badge and estimated call count.
3. Show round zero independent positions.
4. Show critique turns where models challenge each other and record position changes.
5. Open the final brief.
6. Click citations to jump from summary items to exact source turns.
7. Explain that consensus is not treated as truth, because unsupported organizer claims are rejected.

## Limitations

The MVP only uses the user question and pasted context.
It labels model claims as assertions, not verified facts.
It does not perform web research or document RAG yet.
It intentionally avoids confidence scores because agreement can hide lost evidence.
# AI-RoundTable
