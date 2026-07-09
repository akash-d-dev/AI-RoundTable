export function safeJsonParse(text, fallback = {}) {
  if (!text || typeof text !== "string") return fallback;

  try {
    return JSON.parse(text);
  } catch {
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return fallback;
    try {
      return JSON.parse(match[0]);
    } catch {
      return fallback;
    }
  }
}

export function compactError(error) {
  if (!error) return "Unknown error";
  if (typeof error === "string") return error;
  return error.message ?? "Unknown error";
}
