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

type PhotoPoint = { x: number; y: number };
export type PhotoWire = { from: PhotoPoint; to: PhotoPoint; via: PhotoPoint[]; fromHole?: string | null; toHole?: string | null; color?: string };

export type PhotoAnalysis<Wire = PhotoWire> = {
  breadboard: boolean;
  columns?: number[];
  railBridges?: { afterColumn: number; rail: "top+" | "top-" | "bottom+" | "bottom-" }[];
  image?: { width: number; height: number };
  homography?: number[][]; // píxeles de la foto -> píxeles del tablero rectificado
  rectified?: { width: number; height: number };
  holes?: Record<string, PhotoPoint>;
  components: LocalDetection[];
  wires?: Wire[];
  error?: string;
};

export function splitPhotoHole(id: string, columnsPerBoard: number, totalColumns: number) {
  const match = /^([a-j]|(?:top|bottom)[+-])(\d+)$/.exec(id);
  if (!match) return null;
  const column = Number(match[2]) - 1;
  if (column < 0 || column >= totalColumns) return null;
  return { section: Math.floor(column / columnsPerBoard), hole: `${match[1]}${column % columnsPerBoard + 1}` };
}

export function retainedPhotoColumns(total: number, columnsPerBoard: number, usedSections: Iterable<number>) {
  const complete = Math.floor(total / columnsPerBoard);
  if (complete === 0 || total % columnsPerBoard === 0) return total;
  return [...usedSections].some(section => section >= complete) ? total : complete * columnsPerBoard;
}

export function photoColumn(x: number, columns: number[]) {
  const right = columns.findIndex(center => center > x);
  if (right === 0) return 0;
  if (right === -1) return columns.length - 1;
  return right - 1 + (x - columns[right - 1]) / (columns[right] - columns[right - 1]);
}

type LocalDetection = { x: number; y: number; label: string; box?: [number, number, number, number]; vertical?: boolean; external?: boolean; dipPackage?: boolean };

// Información que acompaña a cada pieza importada de una foto.
export type PhotoMeta = {
  board: string;
  x: number; // posición normalizada sobre el tablero (-0.5 a 0.5)
  y: number;
  confidence: number | null; // null = sin clasificar
  samType?: string;
  corrected?: boolean;
  external?: boolean;
};

export type DetectedPart = { x: number; y: number; kind: string; confidence: number | null; samType?: string; vertical?: boolean; external?: boolean };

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
  "arduino uno": "arduino-uno-r3",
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

// Confianza mínima para poner un componente en el plano.
export const MIN_CONFIDENCE = 0.52;

function projectPhotoPoint(px: number, py: number, H: number[][]): [number, number] {
  const w = H[2][0] * px + H[2][1] * py + H[2][2];
  return [(H[0][0] * px + H[0][1] * py + H[0][2]) / w, (H[1][0] * px + H[1][1] * py + H[1][2]) / w];
}

export function overlapsWire(item: SamComponent, sam: SamResult, analysis: PhotoAnalysis) {
  const { image, homography, rectified, wires } = analysis;
  if (item.type !== "capacitor" || !image || !homography || !rectified || !wires?.length) return false;
  const [x, y, width, height] = item.bbox;
  if (Math.max(width, height) < 2.6 * Math.min(width, height)) return false;
  const corners = [[x, y], [x + width, y], [x, y + height], [x + width, y + height]]
    .map(([px, py]) => projectPhotoPoint(px * image.width / sam.image.width, py * image.height / sam.image.height, homography));
  const left = Math.min(...corners.map(point => point[0])) / rectified.width - 0.5;
  const right = Math.max(...corners.map(point => point[0])) / rectified.width - 0.5;
  const top = Math.min(...corners.map(point => point[1])) / rectified.height - 0.5;
  const bottom = Math.max(...corners.map(point => point[1])) / rectified.height - 0.5;
  return wires.some(wire => {
    const path = [wire.from, ...wire.via, wire.to];
    const covered = path.flatMap((point, index) => {
      const next = path[index + 1];
      if (!next) return [point];
      const steps = Math.min(128, Math.max(1, Math.ceil(Math.hypot((next.x - point.x) * rectified.width, (next.y - point.y) * rectified.height) / 2)));
      return Array.from({ length: steps }, (_, step) => ({
        x: point.x + (next.x - point.x) * step / steps,
        y: point.y + (next.y - point.y) * step / steps,
      }));
    }).filter(point => point.x >= left && point.x <= right && point.y >= top && point.y <= bottom);
    if (covered.length < 2) return false;
    const axis = (right - left) * rectified.width > (bottom - top) * rectified.height ? "x" : "y";
    const extent = axis === "x" ? right - left : bottom - top;
    return Math.max(...covered.map(point => point[axis])) - Math.min(...covered.map(point => point[axis])) >= extent * 0.65;
  });
}

function matchLocalResistors(accepted: SamComponent[], analysis: PhotoAnalysis, sx: number, sy: number) {
  const resistors = analysis.components.filter(item => !item.external && item.label === "resistor" && item.box);
  const used = new Set<LocalDetection>();
  const matched = new Map<number, LocalDetection>();
  for (const { id, bbox: [x, y, width, height] } of accepted.filter(item => item.type === "resistor")) {
    const matches = resistors.filter(item => !used.has(item)).flatMap(item => {
      const [left, top, right, bottom] = item.box!;
      const cx = (left + right) / 2;
      const cy = (top + bottom) / 2;
      if (cx < x * sx || cx > (x + width) * sx || cy < y * sy || cy > (y + height) * sy) return [];
      return [{ item, distance: Math.hypot(cx - (x + width / 2) * sx, cy - (y + height / 2) * sy) }];
    });
    matches.sort((a, b) => a.distance - b.distance);
    if (matches[0]) {
      used.add(matches[0].item);
      matched.set(id, matches[0].item);
    }
  }
  return { used, matched };
}

function acceptedSamComponents(sam: SamResult, analysis: PhotoAnalysis, sx: number, sy: number) {
  const controllers = analysis.components.filter(item => item.label === "arduino uno" && item.external && item.box);
  const packages = analysis.components.filter(item => item.dipPackage && item.box);
  return sam.components.filter(item => {
    if (!SAM_TO_KIND[item.type] || (item.type_confidence ?? item.confidence) < MIN_CONFIDENCE
      || overlapsWire(item, sam, analysis)) return false;
    const [x, y, width, height] = item.bbox;
    const cx = (x + width / 2) * sx;
    const cy = (y + height / 2) * sy;
    if (item.type !== "ic" && packages.some(({ box }) =>
      box && cx >= box[0] && cx <= box[2] && cy >= box[1] && cy <= box[3])) return false;
    // Chips and other parts mounted on the controller are already represented by it.
    return !controllers.some(({ box: [left, top, right, bottom] = [0, 0, 0, 0] }) =>
      cx >= left && cx <= right && cy >= top && cy <= bottom);
  });
}

export function complementaryDetections(sam: SamResult, analysis: PhotoAnalysis): LocalDetection[] {
  if (!analysis.image) return [];
  const sx = analysis.image.width / sam.image.width;
  const sy = analysis.image.height / sam.image.height;
  const accepted = acceptedSamComponents(sam, analysis, sx, sy);
  const { used } = matchLocalResistors(accepted, analysis, sx, sy);
  return analysis.components.filter(item => {
    if (item.external && item.label === "arduino uno") return true;
    if (item.external && !item.box) return false;
    if (!item.external && item.label === "resistor") return Boolean(item.box) && !used.has(item);
    if (!item.box || (!item.external && !["led", "capacitor", "integrated circuit", "switch", "push button", "transistor", "buzzer"].includes(item.label))) return false;
    const [left, top, right, bottom] = item.box;
    const area = (right - left) * (bottom - top);
    return area > 0 && !accepted.some(({ type, bbox: [x, y, width, height] }) => {
      if (item.dipPackage && type !== "ic") return false;
      const overlapWidth = Math.min(right, (x + width) * sx) - Math.max(left, x * sx);
      const overlapHeight = Math.min(bottom, (y + height) * sy) - Math.max(top, y * sy);
      return overlapWidth > 0 && overlapHeight > 0
        && overlapWidth * overlapHeight >= 0.5 * Math.min(area, width * height * sx * sy);
    });
  });
}

// Coloca los componentes de SAM sobre el tablero usando la perspectiva que calculó protoboard_mapper.
// Devuelve null si no se pueden alinear (falta la homografía o las fotos tienen otra orientación).
export function projectSamComponents(sam: SamResult, analysis: PhotoAnalysis): DetectedPart[] | null {
  const { image, homography: H, rectified } = analysis;
  if (!image || !H || !rectified) return null;
  const sameShape = Math.abs((sam.image.width / sam.image.height) / (image.width / image.height) - 1) <= 0.02;
  if (!sameShape) return null;
  const sx = image.width / sam.image.width;
  const sy = image.height / sam.image.height;
  const accepted = acceptedSamComponents(sam, analysis, sx, sy);
  const { matched } = matchLocalResistors(accepted, analysis, sx, sy);
  const parts: DetectedPart[] = [];
  for (const item of accepted) {
    const kind = SAM_TO_KIND[item.type];
    const confidence = item.type_confidence ?? item.confidence;
    const [bx, by, bw, bh] = item.bbox;
    const px = (bx + bw / 2) * sx;
    const py = (by + bh / 2) * sy;
    const [rx, ry] = projectPhotoPoint(px, py, H);
    const local = matched.get(item.id);
    const x = local?.x ?? (rx / rectified.width - 0.5);
    const y = local?.y ?? (ry / rectified.height - 0.5);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (Math.abs(x) > 0.52 || Math.abs(y) > 0.52) {
      parts.push({ x: px / image.width - 0.5, y: py / image.height - 0.5, kind, confidence, samType: item.sam_type ?? item.type, external: true });
      continue;
    }
    const outline = item.mask_polygon?.length ? item.mask_polygon : [[bx, by], [bx + bw, by], [bx, by + bh], [bx + bw, by + bh]];
    const projected = outline.map(([u, v]) => projectPhotoPoint(u * sx, v * sy, H));
    const extent = (axis: number) => Math.max(...projected.map(point => point[axis])) - Math.min(...projected.map(point => point[axis]));
    const vertical = local?.vertical ?? (kind === "resistor" && extent(1) > extent(0));
    parts.push({ x, y, kind, confidence, samType: item.sam_type ?? item.type, vertical });
  }
  return parts;
}

export function describeDetection(meta: PhotoMeta, kind: string) {
  if (meta.corrected) return "corregido por ti";
  if (meta.confidence == null) return "sin confirmar";
  const text = `${Math.round(meta.confidence * 100)} % de confianza`;
  const sam = meta.samType && SAM_TO_KIND[meta.samType] && SAM_TO_KIND[meta.samType] !== kind ? ` · SAM veía ${meta.samType}` : "";
  return text + sam;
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
