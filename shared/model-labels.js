import { CURATED_MODELS, SUMMARIZER_MODEL } from "./contracts.js";

const KNOWN_LABELS = new Map([
  ...CURATED_MODELS,
  SUMMARIZER_MODEL,
  { id: "openai/gpt-4o-mini", label: "GPT 4o Mini" },
  { id: "openai/gpt-4.1-mini", label: "GPT 4.1 Mini" },
  { id: "anthropic/claude-3-haiku", label: "Claude 3 Haiku" },
  { id: "google/gemini-2.5-flash", label: "Gemini 2.5 Flash" },
  { id: "google/gemini-3.1-flash-lite-preview", label: "Gemini 3.1 Flash Lite" },
  { id: "xai/grok-4.1-fast-non-reasoning", label: "Grok 4.1 Fast Non-Reasoning" },
].map((model) => [model.id, model.label]));

export function shortModelName(model) {
  const value = typeof model === "string" ? model : model?.id;
  const label = typeof model === "string" ? KNOWN_LABELS.get(model) : model?.label || KNOWN_LABELS.get(value);

  if (label) return label;

  return value?.split("/").pop()?.replaceAll("-", " ") ?? "model";
}

export function modelProvider(model) {
  return model?.provider ?? model?.split("/").shift() ?? "AI";
}
