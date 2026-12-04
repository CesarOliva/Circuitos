export async function replyTo(message: string, signal?: AbortSignal): Promise<string> {
  const response = await fetch("/api/chat", {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message }),
  });
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("El servidor devolvi\u00f3 una respuesta inv\u00e1lida.");
  }
  if (!payload || typeof payload !== "object") throw new Error("Chip devolvi\u00f3 una respuesta inv\u00e1lida.");
  if (!response.ok) {
    throw new Error("error" in payload && typeof payload.error === "string" ? payload.error : "Chip no pudo responder.");
  }
  if (!("reply" in payload) || typeof payload.reply !== "string" || !payload.reply.trim()) {
    throw new Error("Chip devolvi\u00f3 una respuesta vac\u00eda.");
  }
  return payload.reply.trim();
}
