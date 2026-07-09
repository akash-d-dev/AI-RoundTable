import { CURATED_MODELS } from "../../../../shared/contracts.js";

const CURATED_LABELS = new Map(CURATED_MODELS.map((model) => [model.id, model.label]));

export function shortModelName(model) {
  const value = typeof model === "string" ? model : model?.id;
  const label = typeof model === "string" ? CURATED_LABELS.get(model) : model?.label || CURATED_LABELS.get(value);

  if (label) {
    return label
      .replace("GPT 4o Mini", "GPT Mini")
      .replace("Gemini 2.5 Flash", "Gemini")
      .replace("DeepSeek Chat", "DeepSeek");
  }

  return value?.split("/").pop()?.replaceAll("-", " ") ?? "model";
}

export function modelProvider(model) {
  return model?.provider ?? model?.split("/").shift() ?? "AI";
}
