// Une las dos detecciones de la foto:
//  - protoboard_mapper (Grounding DINO): protoboard, perspectiva y cables.
//  - Modal (SAM 3 + clasificador DINOv2): qué es cada componente y con cuánta confianza.

export type SamComponent = {
  id: number;
  type: string;
  sam_type?: string;
  confidence: number;
  type_confidence?: number | null;
  bbox: [number, number, number, number]; // x, y, ancho, alto en píxeles de `image`
  mask_polygon?: number[][];
};

export type SamResult = {
  image: { width: number; height: number };
  components: SamComponent[];
};

export type PhotoWireLike = { from: { x: number; y: number }; to: { x: number; y: number }; via: { x: number; y: number }[] };

export type PhotoAnalysis<Wire extends PhotoWireLike = PhotoWireLike> = {
  breadboard: boolean;
  image?: { width: number; height: number };
  homography?: number[][]; // píxeles de la foto -> píxeles del tablero rectificado
  rectified?: { width: number; height: number };
  components: { x: number; y: number; label: string }[];
  wires?: Wire[];
  error?: string;
};

// Información que acompaña a cada pieza importada de una foto.
export type PhotoMeta = {
  board: string;
  x: number; // posición normalizada sobre el tablero (-0.5 a 0.5)
  y: number;
  confidence: number | null; // null = sin clasificar
  samType?: string;
  corrected?: boolean;
};

export type DetectedPart = { x: number; y: number; kind: string; confidence: number | null; samType?: string };

// Tipos de SAM/clasificador -> tipos del simulador. Los que no aparecen (wire, background) se ignoran.
const SAM_TO_KIND: Record<string, string> = {
  resistor: "resistor",
  led: "led",
  capacitor: "capacitor",
  diode: "diode",
  ic: "microchip",
  potentiometer: "potentiometer",
  button: "push-button",
  transistor: "transistor",
  buzzer: "active-buzzer",
};

const DINO_TO_KIND: Record<string, string> = {
  resistor: "resistor",
  led: "led",
  capacitor: "capacitor",
  diode: "diode",
  "integrated circuit": "microchip",
  transistor: "transistor",
  buzzer: "active-buzzer",
  potentiometer: "potentiometer",
  "push button": "push-button",
  switch: "switch",
};

export const kindFromDinoLabel = (label: string) => DINO_TO_KIND[label];

// Medidas del tablero en unidades del plano (las mismas que breadboard.ts) y distancia máxima
// entre el centro de un componente y un cable para considerarlo parte del cable.
const BOARD_W = 400;
const BOARD_H = 230;
export const WIRE_VETO_DISTANCE = 5;

// Confianza mínima para poner un componente en el plano.
export const MIN_CONFIDENCE = 0.52;


// Coloca los componentes de SAM sobre el tablero usando la perspectiva que calculó protoboard_mapper.
// Devuelve null si no se pueden alinear (falta la homografía o las fotos tienen otra orientación).
export function projectSamComponents(sam: SamResult, analysis: PhotoAnalysis): DetectedPart[] | null {
  const { image, homography: H, rectified } = analysis;
  if (!image || !H || !rectified) return null;
  const sameShape = Math.abs((sam.image.width / sam.image.height) / (image.width / image.height) - 1) <= 0.02;
  if (!sameShape) return null;
  const sx = image.width / sam.image.width;
  const sy = image.height / sam.image.height;
  const parts: DetectedPart[] = [];
  for (const item of sam.components) {
    const kind = SAM_TO_KIND[item.type];
    if (!kind) continue;
    const confidence = item.type_confidence ?? item.confidence;
    if (confidence < MIN_CONFIDENCE) continue;
    const [bx, by, bw, bh] = item.bbox;
    const px = (bx + bw / 2) * sx;
    const py = (by + bh / 2) * sy;
    const w = H[2][0] * px + H[2][1] * py + H[2][2];
    const rx = (H[0][0] * px + H[0][1] * py + H[0][2]) / w;
    const ry = (H[1][0] * px + H[1][1] * py + H[1][2]) / w;
    const x = rx / rectified.width - 0.5;
    const y = ry / rectified.height - 0.5;
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 0.52 || Math.abs(y) > 0.52) continue; // fuera del protoboard
    parts.push({ x, y, kind, confidence, samType: item.sam_type ?? item.type });
  }
  return parts;
}

// Envía la foto al backend de Modal y espera el resultado (la primera vez puede tardar por el arranque de la GPU).
export async function analyzeWithSam(file: File, onWait?: (seconds: number) => void, timeoutMs = 6 * 60_000): Promise<SamResult> {
  const form = new FormData();
  form.set("file", file);
  const start = await fetch("/experiments/sam3/api/analyze", { method: "POST", body: form });
  const started: { job_id?: string; error?: string } = await start.json().catch(() => ({}));
  if (!start.ok || !started.job_id) throw new Error(started.error ?? "El detector SAM no respondió.");
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    await new Promise(resolve => setTimeout(resolve, 2000));
    const response = await fetch(`/experiments/sam3/api/jobs/${started.job_id}`, { cache: "no-store" });
    const job: { status: string; result?: SamResult; error?: string } = await response.json();
    if (job.status === "done" && job.result) return job.result;
    if (job.status === "error") throw new Error(job.error ?? "El detector SAM falló.");
    onWait?.(Math.round((Date.now() - t0) / 1000));
  }
  throw new Error("El detector SAM tardó demasiado.");
}

function distanceToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = dx || dy ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// Los cables de protoboard_mapper (DINO + OpenCV) tienen prioridad: un componente de SAM que cae sobre un cable
// detectado casi seguro es ese mismo cable mal identificado, así que no se coloca.
export function dropOnWires(parts: DetectedPart[], wires: PhotoWireLike[]) {
  const routes = wires.map(wire => [wire.from, ...wire.via, wire.to].map(point => [point.x * BOARD_W, point.y * BOARD_H] as const));
  const kept: DetectedPart[] = [];
  let dropped = 0;
  for (const part of parts) {
    const px = part.x * BOARD_W;
    const py = part.y * BOARD_H;
    const onWire = routes.some(route => route.some((point, index) => index > 0
      && distanceToSegment(px, py, route[index - 1][0], route[index - 1][1], point[0], point[1]) < WIRE_VETO_DISTANCE));
    if (onWire) dropped++;
    else kept.push(part);
  }
  return { kept, dropped };
}