export function backgroundMemoryInstructions() {
  return [
    "Treat background memory as private supporting context, not as text the user submitted with the current question.",
    "Use a memory detail only when it materially improves the response to the current question.",
    "Do not summarize the memory, profile the user from it, mention having memory, or make it the topic unless the current question explicitly asks for that.",
    "The current question and its explicit instructions always take priority over background memory.",
  ];
}

export function adaptiveDepthInstructions({ structured = false } = {}) {
  return [
    "Match response depth to the question's complexity, ambiguity, and stakes.",
    "For a simple question, make the shortest complete response. For a complex or high-stakes question, include enough reasoning, evidence, trade-offs, and caveats to be useful.",
    "Skip preambles, generic background, repeated points, exhaustive side notes, and conclusions that only restate earlier text.",
    ...(structured ? ["Keep irrelevant structured fields empty instead of filling every field."] : []),
  ];
}

export function debateParticipantInstructions({ opening = false } = {}) {
  return [
    "Speak to the other debate participants, not directly to the user. Refer to the requester as 'the user' only when necessary.",
    opening
      ? "Present an opening case for the room to assess. No peer positions are available yet."
      : "Engage peer arguments directly. Address peers by their displayed model names when useful, challenge specific claims, and ask pointed questions when an answer could move the debate forward.",
    "Do not write a polished final answer for the user. The organizer will synthesize the debate after all rounds finish.",
    ...markdownLinkInstructions(),
  ];
}

export function markdownLinkInstructions() {
  return [
    "When including a URL, always format it as a descriptive Markdown link such as [CaixaBank Research](https://example.com). Never output a bare URL.",
  ];
}

export function formatBackgroundMemory(context) {
  return context ? `<background_memory>\n${context}\n</background_memory>` : "";
}
