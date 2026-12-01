/*
  Geometría de la intro (unidades de mundo, tablero en el plano z = 0).

  Las pistas llegan desde fuera de cuadro, trazadas en octilineal (0°, 45°, 90°) como en un PCB, y
  terminan en vías en un anillo cercano al centro, donde se enciende el núcleo de energía que luego
  da paso a la marca.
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

export type Via = { position: P2; delay: number };

export function buildOuterTraces(count: number, seed = 7) {
  const rand = mulberry32(seed);
  const traces: TraceDef[] = [];
  const vias: Via[] = [];

  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.12;
    const startR = 10.5 + rand() * 4;
    const start: P2 = [Math.cos(angle) * startR, Math.sin(angle) * startR];
    const delay = rand() * 0.42;
    // Vía en un anillo cercano al núcleo: todas las pistas convergen sobre el centro.
    const viaR = 0.9 + rand() * 1.5;
    const via: P2 = [Math.cos(angle) * viaR * 1.25, Math.sin(angle) * viaR];
    traces.push({ points: octilinear(start, via, rand() < 0.5), delay, seed: rand(), dim: 1, radius: 0.021, z: 0 });
    vias.push({ position: via, delay });
  }
  return { traces, vias };
}

/** Capa de pistas lejanas, más tenues, para dar paralaje y profundidad. */
export function buildDepthTraces(count: number, seed = 31) {
  const rand = mulberry32(seed);
  const traces: TraceDef[] = [];
  for (let i = 0; i < count; i++) {
    // Lejos del centro (y sin cruzarlo al subir o bajar): son la capa de fondo
    const side = rand() < 0.5 ? -1 : 1;
    const y = side * (1.7 + rand() * 7.3);
    const x0 = -16 + rand() * 6;
    const len = 8 + rand() * 16;
    const rise = side * rand() * 2.5;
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
