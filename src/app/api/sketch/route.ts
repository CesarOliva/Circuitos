import { runSketch } from "@simulacion/server.ts";
import type { BoardId } from "@simulacion/microcontrollers/types.ts";

export const runtime = "nodejs";

const maxSourceLength = 128 * 1024;

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null || !("board" in body) || !("sketch" in body)) {
    return Response.json({ error: "Selecciona una placa y escribe un sketch." }, { status: 400 });
  }
  const { board, sketch } = body;
  if (board !== "arduino-uno-r3" && board !== "esp32-devkit-v1") {
    return Response.json({ error: "La placa seleccionada no es compatible." }, { status: 400 });
  }
  if (typeof sketch !== "string" || sketch.length === 0 || sketch.length > maxSourceLength) {
    return Response.json({ error: "El código debe tener entre 1 y 128 KB." }, { status: 400 });
  }
  const selectedBoard: BoardId = board;
  const result = await runSketch({ board: selectedBoard, sketch, durationSeconds: 3 });
  return Response.json(result);
}
