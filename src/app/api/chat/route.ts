import { modalOllamaTarget } from "@/lib/llm";

export const runtime = "nodejs";

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export async function POST(request: Request) {
  const bodyText = await request.text();
  if (new TextEncoder().encode(bodyText).byteLength > 8 * 1024) {
    return Response.json({ error: "La pregunta es demasiado larga." }, { status: 413 });
  }

  let body: unknown;
  try {
    body = JSON.parse(bodyText);
  } catch {
    return Response.json({ error: "La solicitud debe ser JSON válido." }, { status: 400 });
  }
  if (!isRecord(body) || typeof body.message !== "string" || !body.message.trim()) {
    return Response.json({ error: "Escribe una pregunta para Chip." }, { status: 400 });
  }

  const message = body.message.trim().slice(0, 2000);
  let target: ReturnType<typeof modalOllamaTarget>;
  try {
    target = modalOllamaTarget();
  } catch {
    return Response.json({ error: "Configura LLM_URL y LLM_KEY para usar Chip en Modal." }, { status: 503 });
  }

  const timeout = AbortSignal.timeout(180_000);
  try {
    const response = await fetch(target.url, {
      method: "POST",
      headers: target.headers,
      signal: AbortSignal.any([timeout, request.signal]),
      cache: "no-store",
      body: JSON.stringify({
        stream: false,
        options: { temperature: 0.2, num_predict: 180 },
        system: "Eres Chip, un tutor de electrónica que responde en español claro. Contesta preguntas generales y de electrónica con precisión, en 2 a 4 frases. Distingue sonido, corriente y voltaje; no uses la palabra descarga como sinónimo de corriente. Un buzzer convierte energía eléctrica en sonido; no da descargas. Si una pregunta depende del circuito actual y no recibiste sus datos, dilo y pide esos datos. No inventes mediciones ni afirmes que modificaste el playground.",
        prompt: message,
      }),
    });

    if (response.status === 404) {
      return Response.json({ error: "El modelo de Ollama en Modal no está disponible." }, { status: 503 });
    }
    if (!response.ok) {
      return Response.json({ error: "Modal no pudo responder a la pregunta." }, { status: 502 });
    }
    const result: unknown = await response.json();
    if (!isRecord(result) || typeof result.response !== "string" || !result.response.trim()) {
      return Response.json({ error: "Chip devolvió una respuesta vacía." }, { status: 502 });
    }
    return Response.json({ reply: result.response.trim().slice(0, 4000) });
  } catch {
    return Response.json({
      error: timeout.aborted
        ? "Chip tardó demasiado en responder. Intenta una pregunta más concreta."
        : "No se pudo contactar con Modal. Comprueba LLM_URL y que el despliegue esté activo.",
    }, { status: timeout.aborted ? 504 : 502 });
  }
}
