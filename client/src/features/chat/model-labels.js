export function shortModelName(model) {
  const value = typeof model === "string" ? model : model?.id;
  const label = typeof model === "string" ? model : model?.label;

  if (label) {
    return label
      .replace("GPT 4o Mini", "GPT Mini")
      .replace("Claude Haiku 4.5", "Haiku")
      .replace("Gemini 2.5 Flash", "Gemini")
      .replace("DeepSeek Chat", "DeepSeek");
  }

  return value?.split("/").pop()?.replaceAll("-", " ") ?? "model";
}

export function modelProvider(model) {
  return model?.provider ?? model?.split("/").shift() ?? "AI";
}
