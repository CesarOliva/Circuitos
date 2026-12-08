type ModalOllamaTarget = {
  url: string;
  headers: Record<string, string>;
};

export function modalOllamaTarget(): ModalOllamaTarget {
  const base = process.env.LLM_URL?.trim().replace(/\/$/, "");
  const key = process.env.LLM_KEY?.trim();

  if (!base || !key) {
    throw new Error("LLM_URL y LLM_KEY son obligatorios para usar Ollama en Modal.");
  }

  return {
    url: `${base}/api/generate`,
    headers: { "Content-Type": "application/json", "x-api-key": key },
  };
}