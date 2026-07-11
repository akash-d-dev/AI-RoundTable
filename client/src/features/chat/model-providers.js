// Provider grouping + accent colors for the in-composer model picker.
// Accents are used only as small identifier dots; the rest of the picker
// uses the existing token palette (mesh / line / subtle / elevated ...).

const PROVIDER_ACCENT = {
  openai: "#10a37f",
  anthropic: "#cc7a52",
  google: "#3f7de0",
  xai: "#3a3a3a",
  "x-ai": "#3a3a3a",
  amazon: "#d98b2b",
  mistral: "#e0663a",
  deepseek: "#4b6bdb",
  meta: "#4a6cf0",
  cohere: "#b0568a",
  alibaba: "#7c5cc4",
  moonshot: "#2f9e9e",
  nvidia: "#76b900",
};

const FALLBACK_ACCENT = "#9a958b";

export function providerAccent(provider) {
  if (!provider) return FALLBACK_ACCENT;
  return PROVIDER_ACCENT[provider.toLowerCase()] ?? FALLBACK_ACCENT;
}

// Groups models by provider, preserving the order providers first appear in
// the models array (so the server controls ordering, not this file).
export function groupModelsByProvider(models, resolveProvider) {
  const order = [];
  const byProvider = new Map();
  for (const model of models) {
    const provider = resolveProvider(model) || "Other";
    if (!byProvider.has(provider)) {
      byProvider.set(provider, []);
      order.push(provider);
    }
    byProvider.get(provider).push(model);
  }
  return order.map((provider) => ({ provider, models: byProvider.get(provider) }));
}
