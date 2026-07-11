const MAX_ENTRIES = 200;
const entries = [];

export function authLog(step, details = {}) {
  const entry = { at: new Date().toISOString(), step, ...details };
  entries.push(entry);
  if (entries.length > MAX_ENTRIES) entries.shift();
  if (typeof globalThis.window !== "undefined") {
    globalThis.window.__AI_COUNCIL_AUTH_LOG__ = entries;
  }
  console.info(`[auth] ${entry.at} ${step}`, details);
}
