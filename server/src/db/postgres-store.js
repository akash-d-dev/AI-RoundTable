import { EventEmitter } from "node:events";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

const migrationPath = fileURLToPath(new URL("./migrations/001_init.sql", import.meta.url));

function toDiscussion(row) {
  if (!row) return null;
  return {
    id: row.id,
    question: row.question,
    context: row.context,
    models: row.models,
    rounds: row.rounds,
    status: row.status,
    error: row.error,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    expiresAt: row.expires_at.toISOString(),
  };
}

function toTurn(row) {
  return {
    id: row.id,
    discussionId: row.discussion_id,
    model: row.model,
    alias: row.alias,
    round: row.round,
    phase: row.phase,
    status: row.status,
    content: row.content,
    payload: row.payload,
    latencyMs: row.latency_ms,
    error: row.error,
    createdAt: row.created_at.toISOString(),
  };
}

function toEvent(row) {
  return {
    id: Number(row.id),
    discussionId: row.discussion_id,
    type: row.type,
    payload: row.payload,
    createdAt: row.created_at.toISOString(),
  };
}

function toBrief(row) {
  if (!row) return null;
  return {
    discussionId: row.discussion_id,
    status: row.status,
    payload: row.payload,
    createdAt: row.created_at.toISOString(),
  };
}

export class PostgresStore {
  constructor(databaseUrl) {
    this.sql = postgres(databaseUrl, { max: 8 });
    this.emitter = new EventEmitter();
    this.emitter.setMaxListeners(200);
  }

  async migrate() {
    const migration = await readFile(migrationPath, "utf8");
    await this.sql.unsafe(migration);
  }

  async createDiscussion(discussion) {
    const [row] = await this.sql`
      INSERT INTO discussions ${this.sql({
        id: discussion.id,
        question: discussion.question,
        context: discussion.context,
        models: this.sql.json(discussion.models),
        rounds: discussion.rounds,
        status: discussion.status,
        error: discussion.error ?? null,
        created_at: discussion.createdAt,
        updated_at: discussion.updatedAt,
        expires_at: discussion.expiresAt,
      })}
      RETURNING *
    `;
    return toDiscussion(row);
  }

  async updateDiscussion(id, patch) {
    const [current] = await this.sql`SELECT * FROM discussions WHERE id = ${id}`;
    if (!current) return null;
    const next = {
      status: patch.status ?? current.status,
      error: patch.error ?? current.error,
      updated_at: new Date().toISOString(),
    };
    const [row] = await this.sql`
      UPDATE discussions
      SET status = ${next.status}, error = ${next.error}, updated_at = ${next.updated_at}
      WHERE id = ${id}
      RETURNING *
    `;
    return toDiscussion(row);
  }

  async getDiscussion(id) {
    const [row] = await this.sql`SELECT * FROM discussions WHERE id = ${id}`;
    return toDiscussion(row);
  }

  async deleteDiscussion(id) {
    await this.sql`DELETE FROM discussions WHERE id = ${id}`;
  }

  async addTurn(turn) {
    const [row] = await this.sql`
      INSERT INTO turns ${this.sql({
        id: turn.id,
        discussion_id: turn.discussionId,
        model: turn.model,
        alias: turn.alias,
        round: turn.round,
        phase: turn.phase,
        status: turn.status,
        content: turn.content,
        payload: this.sql.json(turn.payload),
        latency_ms: turn.latencyMs ?? null,
        error: turn.error ?? null,
        created_at: turn.createdAt,
      })}
      RETURNING *
    `;
    return toTurn(row);
  }

  async listTurns(discussionId) {
    const rows = await this.sql`
      SELECT * FROM turns
      WHERE discussion_id = ${discussionId}
      ORDER BY round ASC, created_at ASC
    `;
    return rows.map(toTurn);
  }

  async addEvent(discussionId, type, payload = {}) {
    const [row] = await this.sql`
      INSERT INTO discussion_events ${this.sql({
        discussion_id: discussionId,
        type,
        payload: this.sql.json(payload),
      })}
      RETURNING *
    `;
    const event = toEvent(row);
    this.emitter.emit(`event:${discussionId}`, event);
    return event;
  }

  async listEvents(discussionId, afterId = 0) {
    const rows = await this.sql`
      SELECT * FROM discussion_events
      WHERE discussion_id = ${discussionId} AND id > ${afterId}
      ORDER BY id ASC
    `;
    return rows.map(toEvent);
  }

  onEvent(discussionId, listener) {
    const key = `event:${discussionId}`;
    this.emitter.on(key, listener);
    return () => this.emitter.off(key, listener);
  }

  async saveBrief(discussionId, status, payload) {
    const [row] = await this.sql`
      INSERT INTO briefs ${this.sql({
        discussion_id: discussionId,
        status,
        payload: this.sql.json(payload),
      })}
      ON CONFLICT (discussion_id)
      DO UPDATE SET status = EXCLUDED.status, payload = EXCLUDED.payload, created_at = now()
      RETURNING *
    `;
    return toBrief(row);
  }

  async getBrief(discussionId) {
    const [row] = await this.sql`SELECT * FROM briefs WHERE discussion_id = ${discussionId}`;
    return toBrief(row);
  }

  async snapshot(discussionId) {
    const discussion = await this.getDiscussion(discussionId);
    if (!discussion) return null;
    return {
      discussion,
      turns: await this.listTurns(discussionId),
      brief: await this.getBrief(discussionId),
    };
  }

  async deleteExpired(now = new Date()) {
    await this.sql`DELETE FROM discussions WHERE expires_at <= ${now.toISOString()}`;
  }
}
