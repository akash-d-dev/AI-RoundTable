export function safeJsonParse(text, fallback = {}) {
  const result = parseJsonResult(text);
  return result.success ? result.value : fallback;
}

export function parseJsonResult(text) {
  if (!text || typeof text !== "string") {
    return { success: false, error: new Error("Response was empty.") };
  }

  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)?.[1];
  const embedded = trimmed.match(/\{[\s\S]*\}/)?.[0];
  const candidates = [...new Set([trimmed, fenced, embedded].filter(Boolean))];
  let error = new Error("Response did not contain valid JSON.");
  for (const candidate of candidates) {
    try {
      return { success: true, value: JSON.parse(candidate) };
    } catch (candidateError) {
      error = candidateError;
    }
  }
  return { success: false, error };
}

export function compactError(error) {
  if (!error) return "Unknown error";
  if (typeof error === "string") return error;
  return error.message ?? "Unknown error";
}
