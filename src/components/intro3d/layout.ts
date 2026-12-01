/*
  Geometría del circuito de la intro (unidades de mundo, tablero en el plano z = 0).

  Circuito central, eléctricamente coherente:
    U1 (chip, salida a 5 V) ─ R1 220 Ω ─ LED1 rojo  ─ GND de U1
    U1 (chip, salida a 5 V) ─ R2 150 Ω ─ LED2 azul  ─ GND de U1
  I(LED1) = (5 V − 2.0 V) / 220 Ω ≈ 13.6 mA      I(LED2) = (5 V − 3.0 V) / 150 Ω ≈ 13.3 mA
  Ambas por debajo de los 20 mA de un LED de 5 mm y de lo que entrega un pin típico.

  Las pistas exteriores llegan desde fuera de cuadro: unas terminan en los pines superiores del chip
  y otras en vías (pads) alrededor del circuito. Se trazan en octilineal (0°, 45°, 90°) como en un PCB.
*/

export type P2 = [number, number];

export type TraceDef = {
  points: P2[];
  /** 0–0.45 · retraso relativo con que empieza a dibujarse */
  delay: number;
  /** 0–1 · variación de las chispas */
  seed: number;
  /** multiplicador de brillo (capas de fondo más tenues) */
  dim: number;
  radius: number;
  z: number;
};

export const CHIP_HALF = 0.55;
const PIN_EDGE = 0.62;

// ── Piezas del circuito central ────────────────────────────────────────────────────
// Los pads son los extremos exactos de las pistas internas: las patas de cada pieza caen en ellos.
export const PARTS = {
  r1: { a: [-1.15, 0.25] as P2, b: [-2.05, 0.25] as P2, bands: ["red", "red", "brown", "gold"] as const }, // 220 Ω
  r2: { a: [1.15, 0.25] as P2, b: [2.05, 0.25] as P2, bands: ["brown", "green", "brown", "gold"] as const }, // 150 Ω
  led1: { anode: [-2.62, -0.6] as P2, cathode: [-2.32, -0.6] as P2, color: "#ff3a30" },
  led2: { anode: [2.62, -0.6] as P2, cathode: [2.32, -0.6] as P2, color: "#3d8bff" },
};

/** Pistas del circuito central, en el sentido de la corriente (de U1 hacia GND). */
export const INNER_TRACES: P2[][] = [
  // rama izquierda
  [[-PIN_EDGE, 0.25], PARTS.r1.a],
  [PARTS.r1.b, [-2.3, 0.25], [-2.62, -0.07], PARTS.led1.anode],
  [PARTS.led1.cathode, [-2.32, -1.0], [-0.6, -1.0], [-0.25, -0.65], [-0.25, -PIN_EDGE]],
  // rama derecha (espejo)
  [[PIN_EDGE, 0.25], PARTS.r2.a],
  [PARTS.r2.b, [2.3, 0.25], [2.62, -0.07], PARTS.led2.anode],
  [PARTS.led2.cathode, [2.32, -1.0], [0.6, -1.0], [0.25, -0.65], [0.25, -PIN_EDGE]],
];

// ── Pistas exteriores generadas (deterministas) ────────────────────────────────────

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tramo octilineal de a a b: un recto y un diagonal a 45°, en el orden pedido. */
function octilinear(a: P2, b: P2, diagonalFirst: boolean): P2[] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const d = Math.min(Math.abs(dx), Math.abs(dy));
  const diag: P2 = [Math.sign(dx) * d, Math.sign(dy) * d];
  const straight: P2 = Math.abs(dx) > Math.abs(dy) ? [dx - diag[0], 0] : [0, dy - diag[1]];
  const first = diagonalFirst ? diag : straight;
  const mid: P2 = [a[0] + first[0], a[1] + first[1]];
  const out: P2[] = [a];
  if (Math.hypot(mid[0] - a[0], mid[1] - a[1]) > 1e-3 && Math.hypot(b[0] - mid[0], b[1] - mid[1]) > 1e-3) out.push(mid);
  out.push(b);
  return out;
}

function join(...parts: P2[][]): P2[] {
  const out: P2[] = [];
  for (const part of parts) for (const p of part) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(last[0] - p[0], last[1] - p[1]) > 1e-3) out.push(p);
  }
  return out;
}

export type Via = { position: P2; delay: number };

export function buildOuterTraces(count: number, seed = 7) {
  const rand = mulberry32(seed);
  const traces: TraceDef[] = [];
  const vias: Via[] = [];
  const topPins = [-0.375, -0.225, -0.075, 0.075, 0.225, 0.375];
  let pin = 0;

  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.12;
    const startR = 10.5 + rand() * 4;
    const start: P2 = [Math.cos(angle) * startR, Math.sin(angle) * startR];
    const delay = rand() * 0.42;
    const diagonalFirst = rand() < 0.5;
    const deg = ((angle * 180) / Math.PI + 360) % 360;

    let points: P2[];
    if (deg > 62 && deg < 118 && pin < topPins.length) {
      // Hacia un pin superior del chip: entra en vertical en los últimos tramos, como una pista real.
      const px = topPins[pin];
      const approach: P2 = [px, 1.05 + pin * 0.11];
      points = join(octilinear(start, approach, diagonalFirst), [[px, PIN_EDGE]]);
      pin++;
    } else {
      // Hacia una vía alrededor del circuito; lejos de la franja horizontal donde están las piezas.
      const viaR = 3.05 + rand() * 1.2;
      const nearHorizontal = Math.abs(Math.sin(angle)) < 0.3;
      const via: P2 = nearHorizontal
        ? // fuera de la franja de las piezas (y entre −1.0 y 0.25), para no parecer conectada a ellas
          [Math.sign(Math.cos(angle)) * (viaR + 0.6), Math.sin(angle) * viaR + (Math.sin(angle) >= 0 ? 1.25 : -1.45)]
        : [Math.cos(angle) * viaR, Math.sin(angle) * viaR];
      points = octilinear(start, via, diagonalFirst);
      vias.push({ position: via, delay });
    }
    traces.push({ points, delay, seed: rand(), dim: 1, radius: 0.021, z: 0 });
  }
  return { traces, vias };
}

/** Capa de pistas lejanas, más tenues, para dar paralaje y profundidad. */
export function buildDepthTraces(count: number, seed = 31) {
  const rand = mulberry32(seed);
  const traces: TraceDef[] = [];
  for (let i = 0; i < count; i++) {
    const y = -9 + rand() * 18;
    const x0 = -16 + rand() * 6;
    const len = 8 + rand() * 16;
    const rise = (rand() - 0.5) * 5;
    const a: P2 = [x0, y];
    const b: P2 = [x0 + len * 0.45, y];
    const c: P2 = [b[0] + Math.abs(rise), y + rise];
    const d: P2 = [x0 + len, y + rise];
    const flip = rand() < 0.5 ? -1 : 1;
    const pts = [a, b, c, d].map(([x, yy]) => [x * flip, yy] as P2);
    traces.push({ points: pts, delay: rand() * 0.35, seed: rand(), dim: 0.38, radius: 0.026, z: -0.6 - rand() * 2.2 });
  }
  return traces;
}

export function innerTraceDefs(): TraceDef[] {
  return INNER_TRACES.map((points, i) => ({
    points,
    // la rama izquierda y la derecha se dibujan a la par
    delay: (i % 3) * 0.16,
    seed: (i * 0.37) % 1,
    dim: 1,
    radius: 0.026,
    z: 0,
  }));
}
