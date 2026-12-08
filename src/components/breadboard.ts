import { BREADBOARD_GROUPS, BREADBOARD_RAILS, BREADBOARD_ROWS, Breadboard, type BreadboardOptions } from "@simulacion/index";

// The protoboard's face in playground canvas units, centred on its middle; the 2D card draws it as is
// and the 3D model scales it onto the table. Numbered columns run left to right, rows a–e and f–j sit
// either side of the centre channel, and a pair of power rails runs along the top and the bottom.
export const BB_PITCH = 12;
export const BB_W = 400;
export const BB_H = 230;
export const BB_COLUMNS = BREADBOARD_ROWS;

// Terminal centres relative to a component's origin, in canvas units. Shared with the 3D models.
export const PLAYGROUND_PIN_POSITIONS: Record<string, Array<[number, number]>> = {
  "dc-voltage-source": [[-18, 0], [18, 0]],
  resistor: [[-18, 0], [18, 0]],
  led: [[-6, 12], [6, 12]],
  diode: [[-18, 0], [18, 0]],
  capacitor: [[-6, 12], [6, 12]],
  inductor: [[-18, 0], [18, 0]],
  switch: [[-6, 12], [6, 12]],
  "push-button": [[-12, 12], [12, 12]],
  potentiometer: [[-12, 12], [0, 12], [12, 12]],
  ldr: [[-6, 12], [6, 12]],
  "dc-motor": [[-18, 0], [-6, 0]],
  "active-buzzer": [[-6, 12], [6, 12]],
  ultrasonic: [[-18, 12], [-6, 12], [6, 12], [18, 12]],
  "transistor-bjt": [[-12, 12], [0, 12], [12, 12]],
};

// Each row's height, in pitches from the channel.
const ROW_Y: Record<string, number> = {
  "top+": -8.6, "top-": -7.6,
  a: -5, b: -4, c: -3, d: -2, e: -1,
  f: 1, g: 2, h: 3, i: 4, j: 5,
  "bottom-": 7.6, "bottom+": 8.6,
};
const BB_ROWS = Object.keys(ROW_Y);
export const BB_LETTERS: readonly string[] = BREADBOARD_GROUPS;

export const bbX = (column: number, columns = BB_COLUMNS) => (column - (columns + 1) / 2) * BB_PITCH;
export const bbY = (row: string) => ROW_Y[row] * BB_PITCH;
// Where the column numbers are printed, and the red and blue lines that mark each rail.
export const BB_NUMBER_Y = 6.3 * BB_PITCH;
export interface Hole {
  id: string;
  x: number;
  y: number;
  // which group of holes it is joined to inside the board
  strip: number;
  index: number;
}

function makeBreadboardLayout(options?: BreadboardOptions) {
  const columns = options?.columns ?? BB_COLUMNS;
  const long = columns > BB_COLUMNS;
  const width = BB_W + (columns - BB_COLUMNS) * BB_PITCH;
  const xAt = (column: number) => bbX(column, columns);
  const yAt = (row: string) => bbY(long && row.startsWith("bottom") ? row === "bottom+" ? "bottom-" : "bottom+" : row);
  const strips = new Breadboard("layout", options).getConnectedTerminalGroups();
  const stripOf = new Map(strips.flatMap((strip, index) => strip.map(id => [id, index] as const)));
  const holes: Hole[] = BB_ROWS.flatMap((row, rowIndex) => Array.from({ length: columns }, (_, index) => {
    const id = `${row}${index + 1}`;
    // Leave a wider gap between groups of rail sockets without changing the terminal-bank pitch.
    const railOffset = long && row.length > 1 ? (2 - index % 5) * 0.8 : 0;
    return { id, x: xAt(index + 1) + railOffset, y: yAt(row), strip: stripOf.get(id)!, index: rowIndex * columns + index };
  }));
  const holeById = new Map(holes.map(hole => [hole.id, hole]));
  const start = xAt(1) - BB_PITCH * 0.6;
  const end = xAt(columns) + BB_PITCH * 0.6;
  const split = xAt((options?.railSplitAfter ?? BB_COLUMNS) + 0.5);
  const railLines = BREADBOARD_RAILS.map(rail => {
    const y = yAt(rail);
    const lineY = y + Math.sign(y) * (Math.abs(y / BB_PITCH) > 8 ? 0.65 : -0.65) * BB_PITCH;
    return {
      y: lineY,
      sign: rail.endsWith("+") ? "+" : "-",
      segments: long && !options?.continuousRails?.includes(rail)
        ? [[start, split - 7], [split + 7, end]]
        : [[start, end]],
    };
  });
  return { columns, long, width, xAt, yAt, strips, holes, holeById, start, end, railLines, labelX: (columns / 2 + 1.15) * BB_PITCH };
}

export type BreadboardLayout = ReturnType<typeof makeBreadboardLayout>;
const defaultLayout = makeBreadboardLayout();
const layouts = new Map<string, BreadboardLayout>();

export function getBreadboardLayout(options?: BreadboardOptions): BreadboardLayout {
  if (!options) return defaultLayout;
  const key = [options.columns, options.railSplitAfter ?? BB_COLUMNS, ...BREADBOARD_RAILS.filter(rail => options.continuousRails?.includes(rail))].join("/");
  let layout = layouts.get(key);
  if (!layout) {
    layout = makeBreadboardLayout(options);
    layouts.set(key, layout);
  }
  return layout;
}

// The box round every hole of one strip, for marking what a hole is joined to.
export function stripBox(layout: BreadboardLayout, strip: number, pad = BB_PITCH * 0.42) {
  const holes = layout.strips[strip].map(id => layout.holeById.get(id)!);
  const xs = holes.map(hole => hole.x);
  const ys = holes.map(hole => hole.y);
  const [x, y] = [Math.min(...xs) - pad, Math.min(...ys) - pad];
  return { x, y, width: Math.max(...xs) + pad - x, height: Math.max(...ys) + pad - y };
}

// A hole the way a person reads it: "c12", or "12 del riel + superior".
export function holeName(id: string) {
  const rail = BREADBOARD_RAILS.find(name => id.startsWith(name));
  if (!rail) return id;
  return `${id.slice(rail.length)} del riel ${rail.endsWith("+") ? "+" : "−"} ${rail.startsWith("top") ? "superior" : "inferior"}`;
}
