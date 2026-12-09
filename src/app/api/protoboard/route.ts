export const runtime = "nodejs";

const maxImageBytes = 4 * 1024 * 1024;
const maxRequestBytes = maxImageBytes + 64 * 1024;

export async function POST(request: Request) {
  const contentLength = Number(request.headers.get("content-length"));
  if (contentLength > maxRequestBytes) {
    return Response.json({ error: "La foto debe pesar 4 MB o menos." }, { status: 413 });
  }

  const form = await request.formData().catch(() => null);
  const photo = form?.get("photo");
  if (!(photo instanceof File) || photo.size === 0) {
    return Response.json({ error: "Selecciona una foto del protoboard." }, { status: 400 });
  }
  if (photo.size > maxImageBytes) {
    return Response.json({ error: "La foto debe pesar 4 MB o menos." }, { status: 413 });
  }

  const detectorUrl = process.env.DETECTOR_URL?.trim().replace(/\/+$/, "");
  const detectorKey = process.env.DETECTOR_KEY?.trim();
  if (!detectorUrl || !detectorKey) {
    return Response.json({ error: "El servicio de analisis no esta configurado." }, { status: 503 });
  }

  const upstreamForm = new FormData();
  upstreamForm.set("photo", photo, photo.name || "protoboard-image");

  try {
    const upstream = await fetch(`${detectorUrl}/api/protoboard`, {
      method: "POST",
      headers: { "x-api-key": detectorKey },
      body: upstreamForm,
    });
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { "content-type": upstream.headers.get("content-type") ?? "application/json" },
    });
  } catch (error) {
    console.error("No se pudo contactar al servicio de analisis de protoboard", error);
    return Response.json({ error: "No se pudo contactar al servicio de analisis." }, { status: 502 });
  }
}
