"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type SetStateAction } from "react";
import dynamic from "next/dynamic";
import { listProjects, openProject, saveProject } from "@/app/simulador/project-actions";
import {
  ActiveBuzzer,
  Breadboard,
  Capacitor,
  DCVoltageSource,
  DCMotor,
  Diode,
  Inductor,
  LED,
  LDR,
  Microchip,
  Potentiometer,
  PushButton,
  Resistor,
  Switch,
  Transistor,
  UltrasonicSensor,
  type SimulationResult,
} from "@simulacion/index";
import type { Jumper, Locate, Placed } from "./simulador3d/circuit";
import type { Mount } from "./simulador3d/model";
import { detectarFalloAutomatico, estadoLed, type ComponentKind, type FalloAutomatico } from "@/data/componentSpecs";
import type { Course } from "@/content";
import { BB_COLUMNS, BB_H, BB_HOLE, BB_HOLES, BB_LABEL_X, BB_LETTERS, BB_NUMBER_Y, BB_PITCH, BB_RAIL_LINES, BB_W, PLAYGROUND_PIN_POSITIONS, bbX, bbY, holeName, stripBox } from "./breadboard";
import { PartPicture } from "./part-picture";
import { Mascot, type ProjectCircuit } from "./cursos/mascot";
import { validateCircuitDraft, type CircuitDraft } from "./cursos/circuit-draft";
import { BOARDS, specOfBoard, terminalPins, type BoardDesign } from "./simulador/boards";
import { netlist, simularCircuito } from "./simulador/simular";
import "./playground.css";
import "./photo-import.css";
import { PhotoOverlay } from "./photo-overlay";
import { analyzeWithSam, complementaryDetections, describeDetection, kindFromDinoLabel, photoColumn, projectSamComponents, retainedPhotoColumns, splitPhotoHole, type DetectedPart, type PhotoAnalysis, type PhotoMeta, type SamResult } from "./photo-import";

// three.js only loads once someone opens the 3D view.
const Circuit3D = dynamic(() => import("./simulador3d/circuit"), {
  ssr: false,
  loading: () => <div className="circuit-3d"><p className="circuit-3d-note">Cargando vista 3D…</p></div>,
});

type Kind =
  | "breadboard"
  | "battery" | "resistor" | "led" | "diode" | "capacitor" | "inductor"
  | "switch" | "push-button" | "potentiometer" | "ldr" | "ultrasonic"
  | "dc-motor" | "active-buzzer" | "transistor" | "microchip"  | "arduino-uno-r3" | "esp32-devkit-v1";
type Part = {
  id: string;
  kind: Kind;
  x: number;
  y: number;
  rotation: 0 | 1 | 2 | 3;
  value: number;
  on?: boolean;
  position?: number;
  polarity?: "NPN" | "PNP";
  vertical?: boolean;
  // Presente si la pieza viene de una foto: de dónde salió y con cuánta confianza se identificó.
  photo?: PhotoMeta;
  photoColumns?: { start: number; end: number };
};
type TerminalRef = { componentId: string; terminalId: string };
type CanvasPoint = { x: number; y: number };
type SelectionBox = CanvasPoint & { width: number; height: number };
type PhotoRoute = { from: CanvasPoint; to: CanvasPoint; via: CanvasPoint[] };
type Wire = { id: string; from: TerminalRef; to: TerminalRef; photoRoute?: PhotoRoute; color?: string };
type DirectContact = Pick<Wire, "from" | "to">;
type CircuitLayout = { parts: Part[]; wires: Wire[]; width?: number };
export type SavedCircuit = {
  layout: CircuitLayout;
  sketch: string;
  sketchBoard: "arduino-uno-r3" | "esp32-devkit-v1";
};
type EditorState = {
  layout: CircuitLayout;
  past: CircuitLayout[];
  future: CircuitLayout[];
  selectedIds: string[];
  group?: symbol;
};
type PhotoWire = {
  from: CanvasPoint;
  to: CanvasPoint;
  fromHole?: string | null;
  toHole?: string | null;
  via: CanvasPoint[];
  color?: string;
};
type TerminalSpec = { id: string; name?: string; x: number; y: number; ax: number; ay: number; labelX: number; labelY: number; anchor: "start" | "middle" | "end" };
type GroupName = "Montaje" | "Pasivos y controles" | "Sensores y actuadores" | "Semiconductores" | "Microcontroladores";
// `half` is how far the part reaches from its centre, which keeps it inside the canvas.
type ComponentSpec = { name: string; prefix: string; unit: string; value: number; group: GroupName; terminals: TerminalSpec[]; half?: [number, number] };
type Result = SimulationResult;
const FALLA_NOMBRE: Record<FalloAutomatico, string> = {
  "led-burnt": "LED quemado",
  "resistor-open": "resistor abierto",
  "potentiometer-open": "cursor del potenciómetro abierto",
  "inductor-saturated": "inductor saturado",
  "diode-short": "diodo en corto",
  "active-buzzer-silent": "buzzer sin sonido",
  "transistor-short": "transistor en corto C–E",
  "dc-motor-stalled": "motor bloqueado",
};

// Boards are schematic blocks, not to scale: their pins sit on rows along the long edges (UNO) or in columns down the sides (ESP32),
// spaced to fit each terminal's hit area.
const PIN_GAP = 26;
const COMPONENT_SCALE = 0.325;
const SNAP_DISTANCE = BB_PITCH * (2 / 3);
const CONTACT_DISTANCE = BB_PITCH * 0.25;
const isBoard = (kind: Kind) => kind === "arduino-uno-r3" || kind === "esp32-devkit-v1";
const isSimulatablePart = (part: Part): part is Part & { kind: ComponentKind } =>
  !isBoard(part.kind) && part.kind !== "microchip";
const mappedTerminal = (id: string, kind: string, index: number, anchorY: number, labelY?: number, anchorX?: number): TerminalSpec => {
  const [px, py] = PLAYGROUND_PIN_POSITIONS[kind][index];
  const x = px / COMPONENT_SCALE;
  const y = py / COMPONENT_SCALE;
  return {
    id, x, y, ax: anchorX ?? x, ay: anchorY,
    labelX: x < 0 ? -18 : x > 0 ? 18 : 0, labelY: labelY ?? y + 4,
    anchor: x < 0 ? "end" : x > 0 ? "start" : "middle",
  };
};
function boardSpec(design: BoardDesign): ComponentSpec {
  const pins = terminalPins(design);
  const at = (index: number, count: number) => (index - (count - 1) / 2) * PIN_GAP;
  const row = (list: typeof pins, y: number, labelY: number): TerminalSpec[] =>
    list.map((pin, index) => ({ id: pin.id, name: pin.name, x: at(index, list.length), y, ax: at(index, list.length), ay: y, labelX: at(index, list.length), labelY, anchor: "middle" }));
  const column = (list: typeof pins, x: number, labelX: number, anchor: TerminalSpec["anchor"]): TerminalSpec[] =>
    list.map((pin, index) => ({ id: pin.id, name: pin.name, x, y: at(index, list.length), ax: x, ay: at(index, list.length), labelX, labelY: at(index, list.length) + 4, anchor }));
  const common = { name: design.name, prefix: "U", unit: "", value: 0, group: "Microcontroladores" as const };
  if (design.id === "arduino-uno-r3") {
    return { ...common, half: [190, 100], terminals: [...row(pins.filter(pin => pin.y > 0), -80, -62), ...row(pins.filter(pin => pin.y <= 0), 80, 62)] };
  }
  return { ...common, half: [60, 190], terminals: [...column(pins.filter(pin => pin.x < 0), -46, -28, "start"), ...column(pins.filter(pin => pin.x > 0), 46, 28, "end")] };
}

// The generic chip is a DIP-16 straddling the breadboard's centre channel: pins 1–8 sit on row e, pins 16–9 on row f,
// one column apart, so every pin lands on a hole. Its units are one breadboard pitch in playground canvas units.
const CHIP_PITCH = BB_PITCH / COMPONENT_SCALE;
const chipPin = (id: string, column: number, row: -1 | 1): TerminalSpec => {
  const x = (column - 3.5) * CHIP_PITCH;
  const y = row * CHIP_PITCH;
  return { id, x, y, ax: x, ay: y, labelX: x, labelY: y + row * 20, anchor: "middle" };
};

const specs: Record<Kind, ComponentSpec> = {
  // Its terminals are the holes, laid out in ./breadboard.
  breadboard: { name: "Protoboard", prefix: "PB", unit: "", value: 0, group: "Montaje", terminals: [], half: [BB_W / 2, BB_H / 2] },
  battery: { name: "Batería DC", prefix: "V", unit: "V", value: 9, group: "Pasivos y controles", terminals: [mappedTerminal("+", "dc-voltage-source", 0, 0, undefined, -40), mappedTerminal("-", "dc-voltage-source", 1, 0, undefined, 40)] },
  resistor: { name: "Resistencia", prefix: "R", unit: "Ω", value: 470, group: "Pasivos y controles", terminals: [mappedTerminal("1", "resistor", 0, 0, undefined, -40), mappedTerminal("2", "resistor", 1, 0, undefined, 40)] },
  led: { name: "LED rojo", prefix: "D", unit: "V", value: 2.1, group: "Semiconductores", terminals: [mappedTerminal("A", "led", 0, 22), mappedTerminal("K", "led", 1, 22)] },
  diode: { name: "Diodo", prefix: "D", unit: "V", value: 0.7, group: "Semiconductores", terminals: [mappedTerminal("A", "diode", 0, 0, undefined, -40), mappedTerminal("K", "diode", 1, 0, undefined, 40)] },
  capacitor: { name: "Capacitor", prefix: "C", unit: "µF", value: 100, group: "Pasivos y controles", terminals: [mappedTerminal("1", "capacitor", 0, 29), mappedTerminal("2", "capacitor", 1, 29)] },
  inductor: { name: "Inductor", prefix: "L", unit: "mH", value: 100, group: "Pasivos y controles", terminals: [mappedTerminal("1", "inductor", 0, 0, undefined, -40), mappedTerminal("2", "inductor", 1, 0, undefined, 40)] },
  switch: { name: "Switch", prefix: "S", unit: "", value: 0, group: "Pasivos y controles", terminals: [mappedTerminal("1", "switch", 0, 26), mappedTerminal("2", "switch", 1, 26)] },
  "push-button": { name: "Pulsador", prefix: "P", unit: "", value: 0, group: "Pasivos y controles", terminals: [mappedTerminal("1", "push-button", 0, 26), mappedTerminal("2", "push-button", 1, 26)] },
  potentiometer: { name: "Potenciómetro", prefix: "POT", unit: "kΩ", value: 10, group: "Pasivos y controles", terminals: [mappedTerminal("A", "potentiometer", 0, 26), mappedTerminal("W", "potentiometer", 1, 26), mappedTerminal("B", "potentiometer", 2, 26)] },
  ldr: { name: "Fotoresistencia", prefix: "LDR", unit: "lx", value: 10, group: "Sensores y actuadores", terminals: [mappedTerminal("1", "ldr", 0, 22), mappedTerminal("2", "ldr", 1, 22)] },
  ultrasonic: { name: "Ultrasónico", prefix: "US", unit: "cm", value: 100, group: "Sensores y actuadores", terminals: [
    mappedTerminal("VCC", "ultrasonic", 0, 34, 16, -40),
    mappedTerminal("TRIG", "ultrasonic", 1, 34, 26),
    mappedTerminal("ECHO", "ultrasonic", 2, 34, 16),
    mappedTerminal("GND", "ultrasonic", 3, 34, 26, 40),
  ] },
  "dc-motor": { name: "Motor DC", prefix: "M", unit: "V", value: 6, group: "Sensores y actuadores", terminals: [mappedTerminal("+", "dc-motor", 0, 0, undefined, -30), mappedTerminal("-", "dc-motor", 1, 0, undefined, -12)] },
  "active-buzzer": { name: "Buzzer activo", prefix: "BZ", unit: "V", value: 5, group: "Sensores y actuadores", terminals: [mappedTerminal("+", "active-buzzer", 0, 27), mappedTerminal("-", "active-buzzer", 1, 27)] },
  transistor: { name: "Transistor BJT", prefix: "Q", unit: "β", value: 100, group: "Semiconductores", terminals: [
    mappedTerminal("B", "transistor-bjt", 0, 19, 16, -22),
    mappedTerminal("C", "transistor-bjt", 1, 29),
    mappedTerminal("E", "transistor-bjt", 2, 19, 16, 22),
  ] },
  microchip: {
    name: "Microchip", prefix: "U", unit: "", value: 0, group: "Semiconductores",
    terminals: [...["1", "2", "3", "4", "5", "6", "7", "8"].map((id, index) => chipPin(id, index, -1)), ...["16", "15", "14", "13", "12", "11", "10", "9"].map((id, index) => chipPin(id, index, 1))],
    half: [CHIP_PITCH * 3.5 + 26, CHIP_PITCH + 12],
  },
  "arduino-uno-r3": boardSpec(BOARDS["arduino-uno-r3"]),
  "esp32-devkit-v1": boardSpec(BOARDS["esp32-devkit-v1"]),
};

const groups: GroupName[] = ["Montaje", "Pasivos y controles", "Sensores y actuadores", "Semiconductores", "Microcontroladores"];
type PartFilter = "Todos" | GroupName;
const partFilters: PartFilter[] = ["Todos", ...groups];
type LibraryTab = "Componentes" | "Ejemplos" | "Código";
const kinds = Object.keys(specs) as Kind[];
const examples = [
  { name: "LED con batería", kinds: ["battery", "resistor", "led"] as Kind[], links: [[0, "+", 1, "1"], [1, "2", 2, "A"], [2, "K", 0, "-"]] as const },
  { name: "LED con protoboard", kinds: ["battery", "resistor", "led"] as Kind[], links: [[0, "+", 1, "1"], [1, "2", 2, "A"], [2, "K", 0, "-"]] as const, powerRails: true },
  { name: "Dos LED en serie", kinds: ["battery", "resistor", "led", "led"] as Kind[], links: [[0, "+", 1, "1"], [1, "2", 2, "A"], [2, "K", 3, "A"], [3, "K", 0, "-"]] as const },
  { name: "LED en paralelo", kinds: ["battery", "resistor", "led", "led"] as Kind[], links: [[0, "+", 1, "1"], [1, "2", 2, "A"], [1, "2", 3, "A"], [2, "K", 0, "-"], [3, "K", 0, "-"]] as const },
  { name: "Interruptor y LED", kinds: ["battery", "switch", "resistor", "led"] as Kind[], links: [[0, "+", 1, "1"], [1, "2", 2, "1"], [2, "2", 3, "A"], [3, "K", 0, "-"]] as const },
  { name: "Pulsador y LED", kinds: ["battery", "push-button", "resistor", "led"] as Kind[], links: [[0, "+", 1, "1"], [1, "2", 2, "1"], [2, "2", 3, "A"], [3, "K", 0, "-"]] as const },
  { name: "Potenciómetro y LED", kinds: ["battery", "potentiometer", "led"] as Kind[], links: [[0, "+", 1, "A"], [1, "W", 2, "A"], [2, "K", 0, "-"]] as const },
  { name: "Semáforo de tres LED", kinds: ["battery", "resistor", "led", "led", "led"] as Kind[], links: [[0, "+", 1, "1"], [1, "2", 2, "A"], [1, "2", 3, "A"], [1, "2", 4, "A"], [2, "K", 0, "-"], [3, "K", 0, "-"], [4, "K", 0, "-"]] as const },
  { name: "Motor con interruptor", kinds: ["battery", "switch", "dc-motor"] as Kind[], links: [[0, "+", 1, "1"], [1, "2", 2, "+"], [2, "-", 0, "-"]] as const },
  { name: "Alarma ultrasónica", kinds: ["battery", "ultrasonic", "active-buzzer"] as Kind[], links: [[0, "+", 1, "VCC"], [0, "-", 1, "GND"], [1, "TRIG", 2, "+"], [1, "GND", 2, "-"]] as const },
];
const initialParts: Part[] = [];
const initialSketch = `void setup() {\n  pinMode(13, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrite(13, HIGH);\n  delay(500);\n  digitalWrite(13, LOW);\n  delay(500);\n}`;
const initialCircuit: SavedCircuit = {
  layout: { parts: initialParts, wires: [], width: 960 },
  sketch: initialSketch,
  sketchBoard: "arduino-uno-r3",
};
const photoPartKinds = ["resistor", "led", "diode", "capacitor"] as const;

function photoHole(point: CanvasPoint) {
  const x = point.x * BB_W;
  const y = point.y * BB_H;
  let nearest: string | undefined;
  let distance = BB_PITCH * 0.75;
  for (const hole of BB_HOLES) {
    const offset = Math.hypot(hole.x - x, hole.y - y);
    if (offset < distance) {
      distance = offset;
      nearest = hole.id;
    }
  }
  return nearest;
}

function makePart(parts: Part[], kind: Kind, x: number, y: number, width = 960): Part {
  const spec = specs[kind];
  let count = 1;
  while (parts.some(part => part.id === `${spec.prefix}${count}`)) count++;
  return {
    id: `${spec.prefix}${count}`, kind,
    ...clampTo(kind, x, y, width),
    rotation: 0,
    value: spec.value,
    ...(kind === "switch" || kind === "push-button" ? { on: false } : {}),
    ...(kind === "potentiometer" ? { position: 0.5 } : {}),
    ...(kind === "transistor" ? { polarity: "NPN" as const } : {}),
  };
}

function nextWireId(wires: Wire[]) {
  let index = 1;
  while (wires.some(wire => wire.id === `W${index}`)) index++;
  return `W${index}`;
}

function isDeleteKey(key: string, code: string) {
  return key === "Delete" || key === "Backspace" || code === "Delete" || code === "Backspace";
}

function recordEdit(editor: EditorState, layout: CircuitLayout, group?: symbol): EditorState {
  if (layout.parts === editor.layout.parts && layout.wires === editor.layout.wires) return editor;
  const past = group && group === editor.group ? editor.past : [...editor.past.slice(-99), editor.layout];
  return { ...editor, layout, past, future: [], group };
}

function pasteLayout(layout: CircuitLayout, copied: CircuitLayout) {
  const parts = [...layout.parts];
  const wires = [...layout.wires];
  const ids = new Map<string, string>();
  // Move the group together. Use the opposite direction when it is already at an edge.
  const forward = copied.parts.map(part => clampTo(part.kind, part.x + 24, part.y + 24, layout.width ?? 960));
  const backward = copied.parts.map(part => clampTo(part.kind, part.x - 24, part.y - 24, layout.width ?? 960));
  const dx = Math.min(...forward.map((point, index) => point.x - copied.parts[index].x))
    || Math.max(...backward.map((point, index) => point.x - copied.parts[index].x));
  const dy = Math.min(...forward.map((point, index) => point.y - copied.parts[index].y))
    || Math.max(...backward.map((point, index) => point.y - copied.parts[index].y));
  for (const part of copied.parts) {
    const copy = makePart(parts, part.kind, part.x + dx, part.y + dy, layout.width);
    parts.push({ ...part, id: copy.id, x: copy.x, y: copy.y, rotation: part.rotation });
    ids.set(part.id, copy.id);
  }
  for (const wire of copied.wires) {
    wires.push({
      ...wire,
      id: nextWireId(wires),
      from: { ...wire.from, componentId: ids.get(wire.from.componentId)! },
      to: { ...wire.to, componentId: ids.get(wire.to.componentId)! },
    });
  }
  return { layout: { ...layout, parts, wires }, selectedIds: [...ids.values()] };
}

function setValue(part: Part, value: number) {
  if (part.kind === "capacitor") return value * 1e-6;
  if (part.kind === "inductor") return value * 1e-3;
  if (part.kind === "potentiometer") return value * 1000;
  return value;
}

function terminalPoint(part: Part, id: string): [number, number] {
  const { x, y } = part.kind === "breadboard" ? BB_HOLE.get(id)! : specs[part.kind].terminals.find(item => item.id === id)!;
  const scale = part.kind === "breadboard" ? 1 : COMPONENT_SCALE;
  if (part.rotation) {
    const [rx, ry] = rotateOffset(x, y, part.rotation);
    return [part.x + rx * scale, part.y + ry * scale];
  }
  return part.vertical ? [part.x - y * scale, part.y + x * scale] : [part.x + x * scale, part.y + y * scale];
}

function importedWirePath(route: PhotoRoute, x1: number, y1: number, x2: number, y2: number) {
  const ax = (route.to.x - route.from.x) * BB_W;
  const ay = (route.to.y - route.from.y) * BB_H;
  const lengthSquared = ax * ax + ay * ay;
  const segments = lengthSquared ? route.via.map(point => {
    const px = (point.x - route.from.x) * BB_W;
    const py = (point.y - route.from.y) * BB_H;
    const t = Math.max(0, Math.min(1, (px * ax + py * ay) / lengthSquared));
    return ` L${x1 + t * (x2 - x1) + px - t * ax} ${y1 + t * (y2 - y1) + py - t * ay}`;
  }).join("") : "";
  return `M${x1} ${y1}${segments} L${x2} ${y2}`;
}

function rotateOffset(x: number, y: number, rotation: number): [number, number] {
  switch (rotation % 4) {
    case 1: return [-y, x];
    case 2: return [-x, -y];
    case 3: return [y, -x];
    default: return [x, y];
  }
}

function partHalfSize(kind: Kind, rotation = 0) {
  const [width, height] = specs[kind].half ?? [80, 90];
  return rotation % 2 ? [height, width] : [width, height];
}

function closestBoardHole(x: number, y: number, boards: Part[]) {
  let closest: { board: Part; hole: (typeof BB_HOLES)[number]; x: number; y: number; distance: number } | null = null;
  for (const board of boards) for (const hole of BB_HOLES) {
    const [holeDx, holeDy] = rotateOffset(hole.x, hole.y, board.rotation);
    const holeX = board.x + holeDx;
    const holeY = board.y + holeDy;
    const distance = Math.hypot(x - holeX, y - holeY);
    if (!closest || distance < closest.distance) closest = { board, hole, x: holeX, y: holeY, distance };
  }
  return closest;
}

function snapToBoard(part: Part, x: number, y: number, parts: Part[], width: number) {
  const position = clampTo(part.kind, x, y, width);
  if (part.kind === "breadboard" || isBoard(part.kind)) return position;
  const boards = parts.filter(item => item.kind === "breadboard");
  let snap: { x: number; y: number; distance: number } | null = null;
  for (const terminal of specs[part.kind].terminals) {
    const [terminalX, terminalY] = terminalPoint({ ...part, ...position }, terminal.id);
    const closest = closestBoardHole(terminalX, terminalY, boards);
    if (closest && closest.distance <= SNAP_DISTANCE && (!snap || closest.distance < snap.distance)) {
      snap = { x: closest.x - (terminalX - position.x), y: closest.y - (terminalY - position.y), distance: closest.distance };
    }
  }
  if (!snap) return position;
  const snapped = clampTo(part.kind, snap.x, snap.y, width);
  return snapped.x === snap.x && snapped.y === snap.y ? snapped : position;
}

function calibratedPhotoMount(x: number, y: number, holes: NonNullable<PhotoAnalysis["holes"]>) {
  const rows = new Map<string, { x: number; y: number; column: number; virtualY: number }[]>();
  for (const [id, point] of Object.entries(holes)) {
    const match = /^([a-j]|(?:top|bottom)[+-])(\d+)$/.exec(id);
    if (!match) continue;
    const [, row, column] = match;
    const hole = BB_HOLE.get(`${row}1`);
    if (!hole) continue;
    const samples = rows.get(row) ?? [];
    samples.push({ ...point, column: Number(column) - 1, virtualY: hole.y });
    rows.set(row, samples);
  }
  const levels = [...rows.values()].flatMap(samples => {
    if (samples.length < 2) return [];
    samples.sort((a, b) => a.x - b.x);
    const right = samples.findIndex(sample => sample.x >= x);
    const index = right < 0 ? samples.length - 2 : Math.max(0, right - 1);
    const a = samples[index];
    const b = samples[index + 1];
    if (b.x <= a.x) return [];
    const t = (x - a.x) / (b.x - a.x);
    return [{ y: a.y + t * (b.y - a.y), column: a.column + t * (b.column - a.column), virtualY: a.virtualY }];
  }).sort((a, b) => a.y - b.y);
  if (levels.length < 2 || y < levels[0].y - 0.06 || y > levels[levels.length - 1].y + 0.06) return null;
  const below = levels.findIndex(level => level.y >= y);
  const index = below < 0 ? levels.length - 2 : Math.max(0, below - 1);
  const a = levels[index];
  const b = levels[index + 1];
  if (b.y <= a.y) return null;
  const t = (y - a.y) / (b.y - a.y);
  return { column: a.column + t * (b.column - a.column), y: a.virtualY + t * (b.virtualY - a.virtualY) };
}

function mountImportedPart(part: Part, board: Part, width: number): Part {
  const terminals = specs[part.kind].terminals.map(terminal => terminalPoint(part, terminal.id));
  const rotation = part.rotation || (part.vertical ? 1 : 0);
  if (part.kind === "resistor" || part.kind === "switch") {
    const reach = BB_PITCH * (part.kind === "switch" ? 2 : 1);
    const [first, second] = terminals.map(([pinX, pinY]) => BB_HOLES.flatMap(hole => {
      const [x, y] = rotateOffset(hole.x, hole.y, board.rotation);
      const dx = board.x + x - pinX;
      const dy = board.y + y - pinY;
      return Math.hypot(dx, dy) <= reach + CONTACT_DISTANCE ? [{ id: hole.id, dx, dy }] : [];
    }));
    let pair: Part | undefined;
    let bestScore = Infinity;
    // Share any small pitch mismatch between both leads instead of forcing
    // one lead onto a hole and leaving the other outside contact tolerance.
    for (const a of first) {
      for (const b of second) {
        if (a.id === b.id) continue;
        const error = Math.hypot(a.dx - b.dx, a.dy - b.dy) / 2;
        const dx = (a.dx + b.dx) / 2;
        const dy = (a.dy + b.dy) / 2;
        const distance = Math.hypot(dx, dy);
        const score = distance + error;
        if (error > CONTACT_DISTANCE || distance > reach || score >= bestScore) continue;
        const x = part.x + dx;
        const y = part.y + dy;
        const clamped = clampTo(part.kind, x, y, width, rotation);
        if (clamped.x !== x || clamped.y !== y) continue;
        pair = { ...part, x, y };
        bestScore = score;
      }
    }
    if (pair) return pair;
  }
  let best = part;
  let bestContacts = 0;
  let bestDistance = Infinity;

  for (const [pinX, pinY] of terminals) {
    for (const hole of BB_HOLES) {
      const [holeX, holeY] = rotateOffset(hole.x, hole.y, board.rotation);
      const dx = board.x + holeX - pinX;
      const dy = board.y + holeY - pinY;
      const distance = Math.hypot(dx, dy);
      if (distance > BB_PITCH) continue;
      if (bestContacts === terminals.length && distance >= bestDistance) continue;
      const x = part.x + dx;
      const y = part.y + dy;
      const clamped = clampTo(part.kind, x, y, width, rotation);
      if (clamped.x !== x || clamped.y !== y) continue;
      const candidate = { ...part, x, y };
      const contacts = contactsOnBoard([candidate, board]).length;
      if (contacts < bestContacts || (contacts === bestContacts && distance >= bestDistance)) continue;
      best = candidate;
      bestContacts = contacts;
      bestDistance = distance;
    }
  }
  return best;
}

function contactsOnBoard(parts: Part[]): DirectContact[] {
  const boards = parts.filter(part => part.kind === "breadboard");
  return parts.filter(part => part.kind !== "breadboard" && !isBoard(part.kind)).flatMap(part =>
    specs[part.kind].terminals.flatMap(terminal => {
      const [x, y] = terminalPoint(part, terminal.id);
      const closest = closestBoardHole(x, y, boards);
      return closest && closest.distance <= CONTACT_DISTANCE
        ? [{ from: { componentId: part.id, terminalId: terminal.id }, to: { componentId: closest.board.id, terminalId: closest.hole.id } }]
        : [];
    }),
  );
}

function componentsMountedOnBoard(boardId: string, parts: Part[]) {
  return new Set(contactsOnBoard(parts)
    .filter(contact => contact.to.componentId === boardId)
    .map(contact => contact.from.componentId));
}

// Keeps a part's centre where the whole part stays on the 960 × 560 canvas.
function clampTo(kind: Kind, x: number, y: number, widthOrRotation: number = 960, rotation?: number) {
  const isRotation = widthOrRotation >= 0 && widthOrRotation <= 3;
  const width = isRotation ? 960 : widthOrRotation;
  const [w, h] = partHalfSize(kind, rotation ?? (isRotation ? widthOrRotation : 0));
  return { x: Math.max(w, Math.min(width - w, x)), y: Math.max(h, Math.min(560 - h, y)) };
}

function createComponent(part: Part) {
  const value = setValue(part, part.value);
  switch (part.kind) {
    case "breadboard": return new Breadboard(part.id);
    case "battery": return new DCVoltageSource(part.id, value);
    case "resistor": return new Resistor(part.id, value);
    case "led": return new LED(part.id, "red", value, 0.02);
    case "diode": return new Diode(part.id, value);
    case "capacitor": return new Capacitor(part.id, value, 25);
    case "inductor": return new Inductor(part.id, value, 0, 1);
    case "switch": return new Switch(part.id, part.on ?? false);
    case "push-button": {
      const button = new PushButton(part.id, "NO");
      if (part.on) button.press();
      return button;
    }
    case "potentiometer": {
      return new Potentiometer(part.id, value, part.position ?? 0.5);
    }
    case "ldr": return new LDR(part.id, 10_000, 10, 0.7, value);
    case "ultrasonic": return new UltrasonicSensor(part.id, 2, 400, value);
    case "dc-motor": return new DCMotor(part.id, value, 0.1, 3000, 1.2);
    case "active-buzzer": return new ActiveBuzzer(part.id, value, 0.03);
    case "transistor": return new Transistor(part.id, part.polarity ?? "NPN", value, 0.6, 40);
    case "microchip": return new Microchip(part.id);
    case "arduino-uno-r3":
    case "esp32-devkit-v1": throw new Error("Las placas no son componentes eléctricos del circuito");
  }
}

function solveCircuit(parts: Part[], wires: Wire[], failures: Record<string, FalloAutomatico> = {}): Result {
  const electricalParts = parts.filter(isSimulatablePart);
  const { result, avisos } = simularCircuito(electricalParts, [...wires, ...contactsOnBoard(parts)], failures);
  return result ?? { success: false, nodes: [], components: [], errors: avisos.filter(aviso => aviso.nivel === "error").map(aviso => aviso.mensaje) };
}

function detectCircuitFailures(parts: Part[], measurements: Result["components"]) {
  const byId = new Map(parts.map(part => [part.id, part]));
  const failures: Record<string, FalloAutomatico> = {};
  for (const measurement of measurements) {
    const part = byId.get(measurement.componentId);
    if (!part) continue;
    const failure = part.kind === "led" && estadoLed(part, measurement) === "quemado"
      ? "led-burnt"
      : detectarFalloAutomatico(part, measurement);
    if (failure) failures[part.id] = failure;
  }
  return failures;
}

function simulateCircuit(parts: Part[], wires: Wire[]): { result: Result | null; message: string } {
  try {
    const healthy = solveCircuit(parts, wires);
    if (!healthy.success) {
      return { result: healthy, message: healthy.errors[0] ?? "No se pudo resolver el circuito." };
    }
    const failures = detectCircuitFailures(parts, healthy.components);
    const needsResimulation = Object.values(failures).some(failure => ["resistor-open", "potentiometer-open", "diode-short", "transistor-short"].includes(failure));
    const solved = needsResimulation ? solveCircuit(parts, wires, failures) : healthy;
    const nextResult: Result = {
      ...solved,
      automaticFailures: failures,
      components: solved.components.map(component => {
        const failure = failures[component.componentId];
        if (failure === "active-buzzer-silent") return { ...component, measurements: { ...component.measurements, active: false } };
        if (failure === "dc-motor-stalled") return { ...component, measurements: { ...component.measurements, stalled: true, rpm: 0 } };
        if (failure === "inductor-saturated") return { ...component, measurements: { ...component.measurements, saturated: true } };
        return component;
      }),
    };
    const failureSummary = Object.entries(failures).map(([id, failure]) => `${id}: ${FALLA_NOMBRE[failure]}`).join("; ");
    if (!solved.success) {
      return { result: nextResult, message: failureSummary ? `Fallas detectadas: ${failureSummary}. ${solved.errors[0] ?? "El circuito falló al aplicar el estado."}` : solved.errors[0] ?? "No se pudo resolver el circuito." };
    }
    if (failureSummary) {
      return { result: nextResult, message: `Fallas detectadas: ${failureSummary}.` };
    }
    const led = nextResult.components.find(component => component.type === "led");
    const motor = nextResult.components.find(component => component.type === "dc-motor");
    const buzzer = nextResult.components.find(component => component.type === "active-buzzer");
    const sensor = nextResult.components.find(component => component.type === "ultrasonic");
    const transistor = nextResult.components.find(component => component.type === "transistor-bjt");
    if (led && led.current > 0.002) return { result: nextResult, message: `¡El LED está encendido! Corriente: ${(led.current * 1000).toFixed(1)} mA.` };
    if (motor?.measurements?.rpm) return { result: nextResult, message: `El motor gira a ${Number(motor.measurements.rpm).toFixed(0)} RPM.` };
    if (buzzer?.measurements?.active) return { result: nextResult, message: "El buzzer está activo." };
    if (sensor?.measurements?.triggered) return { result: nextResult, message: `Eco detectado. Pulso: ${Number(sensor.measurements.echoPulseWidthMicroseconds).toFixed(0)} µs.` };
    if (transistor?.measurements?.conducting) return { result: nextResult, message: "El transistor está conduciendo." };
    return { result: nextResult, message: "Simulación activa. Revisa la lectura del componente seleccionado." };
  } catch (error) {
    return { result: null, message: error instanceof Error ? error.message : "Revisa las conexiones del circuito." };
  }
}

function ComponentArt({ part, lit, burnt, active, onSwitchToggle, onPushButtonChange, onPotentiometerChange }: {
  part: Part;
  lit: boolean;
  burnt: boolean;
  active: boolean;
  onSwitchToggle(): void;
  onPushButtonChange(pressed: boolean): void;
  onPotentiometerChange(position: number, group?: symbol): void;
}) {
  const potentiometerDragGroup = useRef<symbol | undefined>(undefined);
  function updatePotentiometerFromPointer(event: PointerEvent<SVGCircleElement>) {
    const matrix = event.currentTarget.getScreenCTM();
    if (!matrix || !potentiometerDragGroup.current) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    onPotentiometerChange(Math.max(0, Math.min(1, (point.x + 24) / 48)), potentiometerDragGroup.current);
  }
  const commonLabel = <>
    <text className="part-name" x="0" y="58">{specs[part.kind].name}</text>
    {specs[part.kind].unit && <text className="part-value" x="0" y="73">{part.value}{specs[part.kind].unit}</text>}
  </>;
  switch (part.kind) {
    case "battery": return <>
      <rect className="part-body battery-body" x="-38" y="-27" width="76" height="54" rx="8" />
      <path className="battery-mark" d="M-10 -8v16m-8-8h16M13 -4v8m-4-4h8" />{commonLabel}
    </>;
    case "resistor": return <>
      <rect className="part-body resistor-body" x="-40" y="-18" width="80" height="36" rx="5" />
      <path className="resistor-mark" d="M-24 0h10l8-8 12 16 10-16 8 8h10" />{commonLabel}
    </>;
    case "led": return <>
      <circle className={`part-body led-body${lit ? " led-on" : ""}${burnt ? " led-burnt" : ""}`} r="29" />
      <path className={`led-mark${burnt ? " led-mark-burnt" : ""}`} d="M-11 -13v26l20-13zM12 -15v30M1 -23l7-8m2 16 9-8" />{commonLabel}
    </>;
    case "diode": return <>
      <rect className="part-body" x="-39" y="-25" width="78" height="50" rx="10" />
      <path className="diode-mark" d="M-13 -15v30l24-15zM15 -16v32" />{commonLabel}
    </>;
    case "capacitor": return <>
      <rect className="part-body capacitor-body" x="-36" y="-29" width="72" height="58" rx="11" />
      <path className="capacitor-mark" d="M-9 -16v32m18-32v32" />{commonLabel}
    </>;
    case "inductor": return <>
      <rect className="part-body" x="-40" y="-28" width="80" height="56" rx="10" />
      <path className="inductor-mark" d="M-24 0c0-19 12-19 12 0s12 19 12 0 12-19 12 0 12 19 12 0" />{commonLabel}
    </>;
    case "switch": return <>
      <rect className={`part-body control-body${part.on ? " control-on" : ""}`} x="-40" y="-26" width="80" height="52" rx="10" />
      <path className="control-mark" d={part.on ? "M-25 0h50" : "M-25 0h13l25-15"} /><circle className="contact-dot" cx="-25" r="3" /><circle className="contact-dot" cx="25" r="3" />
      <path className="component-control switch-control" d={part.on ? "M-25 0h50" : "M-25 0h13l25-15"} role="button" tabIndex={0} aria-label={part.on ? "Abrir switch" : "Cerrar switch"} aria-pressed={part.on ?? false} onClick={event => { event.stopPropagation(); if (!event.shiftKey) onSwitchToggle(); }} onKeyDown={event => { if (!event.repeat && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); event.stopPropagation(); onSwitchToggle(); } }} />
      <text className="part-name" x="0" y="47">Switch {part.on ? "cerrado" : "abierto"}</text>
    </>;
    case "push-button": return <>
      <rect className={`part-body control-body${part.on ? " control-on" : ""}`} x="-40" y="-26" width="80" height="52" rx="10" />
      <path className="control-mark" d="M-25 8h12m26 0h12M-13 8V-5h26V8M0-5v-13" /><circle className="contact-dot" cx="-25" cy="8" r="3" /><circle className="contact-dot" cx="25" cy="8" r="3" />
      <circle className="component-control push-button-control" cy="-18" r="10" role="button" tabIndex={0} aria-label={part.on ? "Pulsador presionado" : "Presionar pulsador"} aria-pressed={part.on ?? false} onPointerDown={event => { if (event.button !== 0 || event.shiftKey) return; event.currentTarget.setPointerCapture(event.pointerId); onPushButtonChange(true); }} onLostPointerCapture={() => onPushButtonChange(false)} onKeyDown={event => { if ((event.key === "Enter" || event.key === " ") && !event.repeat) { event.preventDefault(); onPushButtonChange(true); } }} onKeyUp={event => { if (event.key === "Enter" || event.key === " ") onPushButtonChange(false); }} onBlur={() => { if (part.on) onPushButtonChange(false); }} />
      <text className="part-name" x="0" y="47">Pulsador {part.on ? "presionado" : "libre"}</text>
    </>;
    case "potentiometer": {
      const marker = -24 + (part.position ?? 0.5) * 48;
      return <>
        <rect className="part-body potentiometer-body" x="-40" y="-26" width="80" height="52" rx="10" />
        <path className="resistor-mark" d="M-24 4h9l7-9 10 18 9-18 6 9h7M0-36v22m-5-4 5 4 5-4" />
        <circle className="pot-marker" cx={marker} cy="-16" r="3" />
        <circle className="component-control potentiometer-control" cx={marker} cy="-16" r="10" role="slider" tabIndex={0} aria-label="Posición del potenciómetro" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((part.position ?? 0.5) * 100)} onPointerDown={event => { if (event.shiftKey) return; potentiometerDragGroup.current = Symbol(); event.currentTarget.setPointerCapture(event.pointerId); updatePotentiometerFromPointer(event); }} onPointerMove={event => updatePotentiometerFromPointer(event)} onPointerUp={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); potentiometerDragGroup.current = undefined; }} onPointerCancel={() => { potentiometerDragGroup.current = undefined; }} onLostPointerCapture={() => { potentiometerDragGroup.current = undefined; }} onKeyDown={event => {
          if (!["ArrowLeft", "ArrowDown", "ArrowRight", "ArrowUp", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const position = event.key === "Home" ? 0 : event.key === "End" ? 1 : Math.max(0, Math.min(1, (part.position ?? 0.5) + (["ArrowRight", "ArrowUp"].includes(event.key) ? 0.01 : -0.01)));
          onPotentiometerChange(position);
        }} />{commonLabel}
      </>;
    }
    case "ldr": return <>
      <circle className="part-body ldr-body" r="29" />
      <path className="ldr-mark" d="M-12-12v24l22-12zM14-14v28M-30-23l11 8m-7-20 12 10" />
      <path className="ldr-rays" d="m-30-23 7 4m-3-14 8 8" />{commonLabel}
    </>;
    case "ultrasonic": return <>
      <rect className="part-body ultrasonic-body" x="-40" y="-34" width="80" height="68" rx="7" />
      <circle className="sensor-eye" cx="-18" r="13" /><circle className="sensor-eye" cx="18" r="13" />
      <circle className="sensor-eye-inner" cx="-18" r="6" /><circle className="sensor-eye-inner" cx="18" r="6" />
      <text className="small-mark" x="0" y="31">HC-SR04</text>{commonLabel}
    </>;
    case "dc-motor": return <>
      <circle className={`part-body motor-body${active ? " motor-active" : ""}`} r="30" />
      <path className="motor-mark" d="M-15 0h30M0-15v30" /><text className="motor-letter" x="0" y="5">M</text>{commonLabel}
    </>;
    case "active-buzzer": return <>
      <rect className={`part-body buzzer-body${active ? " buzzer-active" : ""}`} x="-31" y="-27" width="62" height="54" rx="15" />
      <path className="buzzer-mark" d="M-15-8h8l11-9v34L-7 8h-8z" />
      {active && <path className="sound-wave" d="M11-10q11 10 0 20m5-25q16 15 0 30" />}{commonLabel}
    </>;
    case "transistor": return <>
      <circle className="part-body transistor-body" r="29" />
      <path className="transistor-mark" d="M-17 0h12m0-21v42m0-13 23-23m-23 31 23 23m-4-10 4 10-10-3" />
      <text className="part-name" x="0" y="59">BJT {part.polarity ?? "NPN"}</text>
      <text className="part-value" x="0" y="74">β {part.value}</text>
  </>;
    case "arduino-uno-r3":
    case "esp32-devkit-v1": {
      const [w, h] = specs[part.kind].half ?? [0, 0];
      return <>
        <rect className="part-body board-body" x={-w} y={-h} width={2 * w} height={2 * h} rx="8" />
        <text className="part-name" x="0" y="4">{specs[part.kind].name}</text>
      </>;
    }
    case "microchip": {
      // The body spans the centre channel; each pin's leg runs from the body's edge out to its hole.
      const bodyW = CHIP_PITCH * 3.5 + 24;
      const bodyH = CHIP_PITCH * 0.75;
      return <>
        {[-1, 1].map(row => [0, 1, 2, 3, 4, 5, 6, 7].map(index => <line key={`${row}-${index}`} className="chip-leg" x1={(index - 3.5) * CHIP_PITCH} x2={(index - 3.5) * CHIP_PITCH} y1={row * bodyH} y2={row * CHIP_PITCH} />))}
        <rect className="part-body chip-body" x={-bodyW} y={-bodyH} width={2 * bodyW} height={2 * bodyH} rx="6" />
        <circle className="contact-dot" cx={-bodyW + 12} cy={-bodyH + 10} r="3" />
        <text className="part-name" x="0" y="4">Microchip</text>
      </>;
    }
  default: return null;
  }
}

// The protoboard's face: wired holes in the accent, the holes joined to them tinted, the pending hole's strip boxed.
function BreadboardArt({ pending }: { pending: string | null }) {
  const span = [bbX(1) - BB_PITCH * 0.6, bbX(BB_COLUMNS) + BB_PITCH * 0.6];
  const pendingHole = pending ? BB_HOLE.get(pending) : undefined;
  return <>
    <rect className="part-body breadboard-body" x={-BB_W / 2} y={-BB_H / 2} width={BB_W} height={BB_H} rx="8" />
    <rect className="bb-channel" x={span[0]} y="-3.5" width={span[1] - span[0]} height="7" rx="2" />
    {BB_RAIL_LINES.map(line => <g key={line.y} className={line.sign === "+" ? "bb-rail-plus" : "bb-rail-minus"}>
      <line x1={span[0]} x2={span[1]} y1={line.y} y2={line.y} />
      {[-1, 1].map(side => <text key={side} className="bb-sign" x={side * BB_LABEL_X} y={line.y}>{line.sign === "+" ? "+" : "−"}</text>)}
    </g>)}
    {Array.from({ length: BB_COLUMNS }, (_, index) => index + 1).filter(column => column === 1 || column % 5 === 0).map(column =>
      [-1, 1].map(side => <text key={`${column}${side}`} className="bb-print" x={bbX(column)} y={side * BB_NUMBER_Y}>{column}</text>))}
    {BB_LETTERS.map(letter => [-1, 1].map(side => <text key={`${letter}${side}`} className="bb-print" x={side * BB_LABEL_X} y={bbY(letter)}>{letter}</text>))}
    {pendingHole && <rect className="bb-strip bb-strip-pending" rx="3" {...stripBox(pendingHole.strip)} />}
    {BB_HOLES.map(hole => <rect key={hole.id} className={`bb-hole${hole.id === pending ? " bb-hole-pending" : ""}`} x={hole.x - 3} y={hole.y - 3} width="6" height="6" rx="1.2" />)}
  </>;
}

// The holes as targets, above the wires so a wire never hides one; the strip under the pointer is boxed.
function BreadboardHoles({ onHole }: { onHole(id: string): void }) {
  const [hover, setHover] = useState<string | null>(null);
  const hole = hover ? BB_HOLE.get(hover) : undefined;
  return <g onPointerDown={event => event.stopPropagation()} onPointerMove={event => setHover((event.target as Element).getAttribute("data-hole"))} onPointerLeave={() => setHover(null)}>
    {hole && <rect className="bb-strip" rx="3" {...stripBox(hole.strip)} />}
    {BB_HOLES.map(item => <rect key={item.id} className="bb-target" data-hole={item.id} x={item.x - 4} y={item.y - 4} width="8" height="8" onClick={() => onHole(item.id)}><title>{holeName(item.id)}</title></rect>)}
  </g>;
}

export default function Playground({ courses }: { courses: Course[] }) {
  const [{ layout: { parts, wires, width: canvasWidth = 960 }, past, future, selectedIds }, setEditor] = useState<EditorState>({
    layout: { parts: initialParts, wires: [], width: 960 }, past: [], future: [], selectedIds: [],
  });
  const [selectedWireIds, setSelectedWireIds] = useState<string[]>([]);
  const setCircuit = (update: (layout: CircuitLayout) => CircuitLayout, group?: symbol) =>
    setEditor(current => recordEdit(current, update(current.layout), group));
  const setParts = (update: (parts: Part[]) => Part[], group?: symbol) =>
    setCircuit(current => ({ ...current, parts: update(current.parts) }), group);
  const setWires = (update: (wires: Wire[]) => Wire[]) =>
    setCircuit(current => ({ ...current, wires: update(current.wires) }));
  const setSelectedIds = (update: SetStateAction<string[]>) =>
    setEditor(current => ({
      ...current,
      selectedIds: typeof update === "function" ? update(current.selectedIds) : update,
    }));
  const clipboard = useRef<CircuitLayout | null>(null);
  const dragGroup = useRef<symbol | undefined>(undefined);
  const deleteSelectionOnKey = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || event.isComposing || event.ctrlKey
      || event.metaKey || event.altKey || !isDeleteKey(event.key, event.code)
      || (!selectedIds.length && !selectedWireIds.length)) return;
    if (event.target instanceof Element
      && event.target.closest("textarea, select, input:not([type=file]), [contenteditable]:not([contenteditable=false])")) return;
    event.preventDefault();
    finishDrag();
    removeSelected();
    canvasRef.current?.focus({ preventScroll: true });
  });
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => deleteSelectionOnKey(event);
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  const [selectionBox, setSelectionBox] = useState<SelectionBox | null>(null);
  const [pendingTerminal, setPendingTerminal] = useState<TerminalRef | null>(null);
  const [simulating, setSimulating] = useState(false);
  const simulation = useMemo(() => simulating ? simulateCircuit(parts, wires) : null, [simulating, parts, wires]);
  const result = simulation?.result ?? null;
  const [editorMessage, setMessage] = useState<string | null>("Arrastra componentes al área de trabajo. Acerca sus patas a los agujeros de la protoboard para conectarlas sin cable.");
  const [dragging, setDragging] = useState<string | null>(null);
  const [view, setView] = useState<"2d" | "3d">("2d");
  const [canvasZoom, setCanvasZoom] = useState({ scale: 1, centerX: 480, centerY: 280 });
  const mount: Mount = "loose";
  const [importing, setImporting] = useState(false);
  const [photo, setPhoto] = useState<{ url: string; sam: SamResult | null; analysis: PhotoAnalysis } | null>(null);
  const [showPhoto, setShowPhoto] = useState(false);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);
  const [partFilter, setPartFilter] = useState<PartFilter>("Todos");
  const [libraryTab, setLibraryTab] = useState<LibraryTab | "Código">("Componentes");
  const [sketch, setSketch] = useState(initialSketch);
  const [sketchBoard, setSketchBoard] = useState<"arduino-uno-r3" | "esp32-devkit-v1">("arduino-uno-r3");
  const [projectId, setProjectId] = useState<string | null>(null);
  const [projectName, setProjectName] = useState("");
  const [projectPanel, setProjectPanel] = useState<"save" | "list" | null>(null);
  const [projects, setProjects] = useState<{ id: string; nombre: string }[]>([]);
  const [projectBusy, setProjectBusy] = useState(false);
  const [projectMessage, setProjectMessage] = useState("");
  const [projectNeedsLogin, setProjectNeedsLogin] = useState(false);
  const savedCircuit = useRef<string | null>(null);
  const [sketchRunning, setSketchRunning] = useState(false);
  const [sketchOutput, setSketchOutput] = useState("");
  const [guidedExample, setGuidedExample] = useState<number | null>(null);
  const [guidedStep, setGuidedStep] = useState(0);
  const [selectedExample, setSelectedExample] = useState<number | null>(null);
  const [exampleGhost, setExampleGhost] = useState<{ index: number; x: number; y: number; over: boolean } | null>(null);
  const [ghost, setGhost] = useState<{ kind: Kind; x: number; y: number; over: boolean } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const onCanvasWheel = useEffectEvent((event: WheelEvent) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    changeCanvasZoom(canvasZoom.scale * 1.2 ** (-event.deltaY / 100), event.clientX, event.clientY);
  });
  useEffect(() => {
    if (view !== "2d" || showPhoto) return;
    const svg = svgRef.current;
    if (!svg) return;
    svg.addEventListener("wheel", onCanvasWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onCanvasWheel);
  }, [view, showPhoto]);
  const selectionDrag = useRef<{
    pointerId: number;
    start: CanvasPoint;
    clientX: number;
    clientY: number;
    extend: boolean;
    boardId: string | null;
  } | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const dragOffset = useRef<[number, number]>([0, 0]);
  const boardDragAttachments = useRef<Set<string> | null>(null);
  const trayDrag = useRef<{ kind: Kind; x: number; y: number; moved: boolean } | null>(null);
  const exampleDrag = useRef<{ index: number; x: number; y: number; moved: boolean } | null>(null);
  const skipExampleClick = useRef(false);
  const skipClick = useRef(false);
  const locate3d = useRef<Locate | null>(null);
  const canvasPointers = useRef(new Map<number, CanvasPoint>());
  const canvasPinch = useRef<{ distance: number; scale: number; anchor: CanvasPoint } | null>(null);
  const canvasPan = useRef<{ pointerId: number; startX: number; startY: number; centerX: number; centerY: number; horizontalOnly: boolean; active: boolean } | null>(null);
  const selected = selectedIds.length === 1 ? parts.find(part => part.id === selectedIds[0]) ?? null : null;
  const selectedResult = selected ? result?.components.find(component => component.componentId === selected.id) : undefined;
  const selectedFailure = selected ? result?.automaticFailures?.[selected.id] as FalloAutomatico | undefined : undefined;
  const canvasViewWidth = canvasWidth / canvasZoom.scale;
  const canvasViewHeight = 560 / canvasZoom.scale;
  const canvasViewX = Math.max(0, Math.min(canvasWidth - canvasViewWidth, canvasZoom.centerX - canvasViewWidth / 2));
  const canvasViewY = Math.max(0, Math.min(560 - canvasViewHeight, canvasZoom.centerY - canvasViewHeight / 2));
  const ledStates = useMemo(() => new Map(parts.filter(part => part.kind === "led").map(part => {
    if (result?.automaticFailures?.[part.id] === "led-burnt") return [part.id, "quemado"] as const;
    const measurement = result?.success ? result.components.find(component => component.componentId === part.id) : undefined;
    return [part.id, measurement ? estadoLed(part, measurement) : "apagado"] as const;
  })), [parts, result]);
  const ledLit = [...ledStates.values()].some(state => state === "encendido");
  const directContacts = useMemo(() => contactsOnBoard(parts), [parts]);
  const assistantCircuit = useMemo<ProjectCircuit>(() => ({
    components: parts.filter(part => part.kind !== "breadboard").map(part => {
      const spec = specs[part.kind];
      return {
        id: part.id,
        kind: part.kind,
        name: spec.name,
        pins: spec.terminals.map(terminal => ({ id: terminal.id, name: terminal.name })),
        value: spec.unit ? `${part.value} ${spec.unit}` : undefined,
        on: part.on,
        position: part.position,
        polarity: part.polarity,
        detectedFromPhoto: part.photo ? !part.photo.corrected : undefined,
      };
    }),
    connections: netlist(parts, [...wires, ...directContacts]),
    approximateImport: parts.some(part => part.photo) || wires.some(wire => wire.photoRoute),
    simulation: null,
  }), [parts, wires, directContacts]);
  const placed = useMemo<Placed[]>(() => parts.flatMap(part => {
    if (isBoard(part.kind)) return [{ spec: { ...specOfBoard(BOARDS[part.kind]), id: part.id }, x: part.x, y: part.y, rotation: part.rotation, glow: false } as Placed];
    try {
      const component = createComponent(part);
      const ledState = ledStates.get(part.id);
      return [{
        spec: { type: component.type, id: component.id, className: component.name, terminals: component.terminals.map(item => ({ id: item.id, text: item.name })), properties: component.getProperties() },
        x: part.x,
        y: part.y,
        vertical: part.vertical,
        rotation: part.rotation,
        glow: ledState === "encendido",
        burnt: ledState === "quemado",
      }];
    } catch {
      return [];
    }
  }), [parts, ledStates]);
  const jumpers = useMemo<Jumper[]>(() => wires.map(wire => ({
    ...wire,
    live: ledLit,
    selected: selectedWireIds.includes(wire.id),
  })), [wires, ledLit, selectedWireIds]);

  function addPart(kind: Kind, at?: [number, number]) {
    const spec = specs[kind];
    const index = parts.length % 15;
    const [x, y] = at ?? (kind === "breadboard" ? [480, 280] : [125 + (index % 5) * 178, 115 + Math.floor(index / 5) * 170]);
    setEditor(current => {
      const part = makePart(current.layout.parts, kind, x, y, current.layout.width);
      return {
        ...recordEdit(current, { ...current.layout, parts: [...current.layout.parts, part] }),
        selectedIds: [part.id],
      };
    });
    setSimulating(false);
    setMessage(kind === "breadboard" ? "Protoboard añadida. Por dentro, cada columna une sus agujeros a–e y f–j, y cada riel va de punta a punta." : isBoard(kind) ? `${spec.name} añadida. Cablea sus pines; el circuito no la resuelve.` : `${spec.name} añadido. Conecta sus terminales.`);
  }

  function applyCircuitDraft(value: CircuitDraft): { ok: boolean; message?: string } {
    const validation = validateCircuitDraft(value);
    if (!validation.ok) return { ok: false, message: validation.error };

    setEditor(current => {
      const currentWidth = current.layout.width ?? 960;
      const occupied = current.layout.parts.length > 0;
      const kinds = validation.draft.components.map(component => component.kind as Kind);
      const widths = kinds.map(kind => partHalfSize(kind)[0]);
      const rowWidth = widths.reduce((sum, width) => sum + width * 2, 0) + Math.max(0, widths.length - 1) * 42;
      const rowStart = occupied ? currentWidth + 48 : Math.max(48, (currentWidth - rowWidth) / 2);
      const nextWidth = Math.max(currentWidth, rowStart + rowWidth + 48);
      const nextParts = [...current.layout.parts];
      const ids = new Map<string, string>();
      let cursorX = rowStart;

      for (let index = 0; index < validation.draft.components.length; index++) {
        const component = validation.draft.components[index];
        const kind = component.kind as Kind;
        const halfWidth = widths[index];
        const y = index % 2 === 0 ? 240 : 320;
        const part = makePart(nextParts, kind, cursorX + halfWidth, y, nextWidth);
        nextParts.push({
          ...part,
          ...(component.value === undefined ? {} : { value: component.value }),
          ...(component.on === undefined ? {} : { on: component.on }),
          ...(component.position === undefined ? {} : { position: component.position }),
          ...(component.polarity === undefined ? {} : { polarity: component.polarity }),
        });
        ids.set(component.id, part.id);
        cursorX += halfWidth * 2 + 42;
      }

      const nextWires = [...current.layout.wires];
      for (const connection of validation.draft.connections) {
        const fromId = ids.get(connection.from.componentId);
        const toId = ids.get(connection.to.componentId);
        if (!fromId || !toId) return current;
        nextWires.push({
          id: nextWireId(nextWires),
          from: { componentId: fromId, terminalId: connection.from.terminalId },
          to: { componentId: toId, terminalId: connection.to.terminalId },
        });
      }

      const nextLayout = { ...current.layout, parts: nextParts, wires: nextWires, width: nextWidth };
      const addedIds = nextParts.slice(current.layout.parts.length).map(part => part.id);
      return { ...recordEdit(current, nextLayout), selectedIds: addedIds };
    });
    setSelectedWireIds([]);
    setPendingTerminal(null);
    setSimulating(false);
    setView("2d");
    setMessage("Circuito agregado desde Chip. Puedes editarlo, simularlo o deshacer el montaje completo.");
    return { ok: true };
  }

  function loadExample(index: number, step = -1) {
    const example = examples[index];
    const shownCount = step < 0 ? example.kinds.length : Math.min(example.kinds.length, step);
    const board = makePart([], "breadboard", 520, 280);
    const nextParts: Part[] = [board];
    const exampleParts: Part[] = [];
    for (const [partIndex, kind] of example.kinds.slice(0, shownCount).entries()) {
      const part = makePart(nextParts, kind, 250, board.y);
      if (kind !== "battery") {
        const [pinX, pinY] = terminalPoint(part, specs[kind].terminals[0].id);
        const column = 3 + (partIndex - 1) * 7;
        part.x += board.x + bbX(column) - pinX;
        part.y += board.y + bbY("d") - pinY;
      }
      nextParts.push(part);
      exampleParts.push(part);
    }

    const contacts = contactsOnBoard(nextParts);
    const powerRails = "powerRails" in example && example.powerRails;
    const railEndpoint = (sign: "+" | "-", column: number): TerminalRef => ({
      componentId: board.id, terminalId: `top${sign}${column}`,
    });
    function exampleEndpoint(part: Part, terminalId: string): TerminalRef {
      if (powerRails && part.kind === "battery" && (terminalId === "+" || terminalId === "-")) {
        return railEndpoint(terminalId, 3);
      }
      const contact = contacts.find(({ from }) => from.componentId === part.id && from.terminalId === terminalId);
      // Row e shares the strip with the mounted pin in row d and leaves its hole accessible.
      return contact
        ? { componentId: board.id, terminalId: `e${contact.to.terminalId.slice(1)}` }
        : { componentId: part.id, terminalId };
    }

    const nextWires: Wire[] = example.links.filter(([fromIndex, , toIndex]) => fromIndex < shownCount && toIndex < shownCount).map(([fromIndex, fromTerminal, toIndex, toTerminal], wireIndex) => ({
      id: `W${wireIndex + 1}`,
      from: exampleEndpoint(exampleParts[fromIndex], fromTerminal),
      to: exampleEndpoint(exampleParts[toIndex], toTerminal),
    }));
    const battery = exampleParts[0];
    if (powerRails && battery) {
      for (const sign of ["+", "-"] as const) {
        nextWires.push({
          id: nextWireId(nextWires),
          from: { componentId: battery.id, terminalId: sign },
          to: railEndpoint(sign, 1),
        });
      }
    }
    setEditor(current => ({ ...recordEdit(current, { parts: nextParts, wires: nextWires }), selectedIds: [] }));
    setSelectedWireIds([]); setPendingTerminal(null); setSimulating(false); setView("2d");
    setGuidedExample(step < 0 ? null : index); setGuidedStep(step);
    const addedKind = example.kinds[shownCount - 1] ?? "breadboard";
    setMessage(step < 0 ? `Ejemplo «${example.name}» cargado.` : `Paso ${step + 1}: ${specs[addedKind].name} en el montaje.`);
  }

  async function runSketch() {
    setSketchRunning(true);
    setSketchOutput("Compilando y ejecutando sketch…");
    try {
      const response = await fetch("/api/sketch", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ board: sketchBoard, sketch }),
      });
      const text = await response.text();
      let formatted = text;
      try {
        const payload: unknown = JSON.parse(text);
        if (typeof payload === "object" && payload !== null && "diagnostics" in payload && Array.isArray(payload.diagnostics)) {
          formatted = payload.diagnostics.map(item => typeof item === "object" && item !== null && "message" in item ? String(item.message) : "").filter(Boolean).join("\n");
          if ("serial" in payload && Array.isArray(payload.serial)) formatted += `\n${payload.serial.map(item => typeof item === "object" && item !== null && "text" in item ? String(item.text) : "").filter(Boolean).join("\n")}`;
          if ("errors" in payload && Array.isArray(payload.errors)) formatted += `\n${payload.errors.join("\n")}`;
          if (response.ok && !formatted.trim()) formatted = "Sketch ejecutado sin mensajes de compilación ni salida serie.";
        }
      } catch { /* Show the server response as received. */ }
      setSketchOutput(formatted.trim() || `La ejecución terminó con estado ${response.status}.`);
    } catch (error) {
      setSketchOutput(error instanceof Error ? error.message : "No se pudo ejecutar el sketch.");
    } finally {
      setSketchRunning(false);
    }
  }
  async function runProjectAction(action: () => Promise<void>) {
    setProjectBusy(true);
    setProjectMessage("");
    setProjectNeedsLogin(false);
    try {
      await action();
    } catch {
      setProjectMessage("No se pudo acceder a los proyectos. Intenta de nuevo.");
    } finally {
      setProjectBusy(false);
    }
  }

  function showProjectError(error: string) {
    setProjectMessage(error);
    setProjectNeedsLogin(error.startsWith("Inicia sesión"));
  }

  function currentCircuit(): SavedCircuit {
    return { layout: { parts, wires, width: canvasWidth }, sketch, sketchBoard };
  }

  async function saveCurrentProject() {
    const circuit = currentCircuit();
    await runProjectAction(async () => {
      const response = await saveProject(projectId, projectName, circuit);
      if ("error" in response && response.error) return showProjectError(response.error);
      setProjectId(response.id);
      setProjectName(response.nombre);
      savedCircuit.current = JSON.stringify(circuit);
      setProjectPanel(null);
      setProjectMessage("Proyecto guardado.");
    });
  }

  async function showProjects() {
    setProjectPanel("list");
    setProjects([]);
    await runProjectAction(async () => {
      const response = await listProjects();
      if ("error" in response && response.error) return showProjectError(response.error);
      setProjects(response.projects);
    });
  }

  function canReplaceProject() {
    return JSON.stringify(currentCircuit()) === (savedCircuit.current ?? JSON.stringify(initialCircuit))
      || window.confirm("Tienes cambios sin guardar. ¿Quieres reemplazar el circuito abierto?");
  }

  function replaceProject(contenido: SavedCircuit, id: string | null, nombre: string) {
    setEditor({ layout: contenido.layout, past: [], future: [], selectedIds: [] });
    setSketch(contenido.sketch);
    setSketchBoard(contenido.sketchBoard);
    setSketchOutput("");
    setProjectId(id);
    setProjectName(nombre);
    savedCircuit.current = id ? JSON.stringify({
      layout: { parts: contenido.layout.parts, wires: contenido.layout.wires, width: contenido.layout.width ?? 960 },
      sketch: contenido.sketch,
      sketchBoard: contenido.sketchBoard,
    }) : null;
    setSelectedWireIds([]);
    setPendingTerminal(null);
    setSimulating(false);
    setPhoto(null);
    setShowPhoto(false);
    setGuidedExample(null);
    setSelectedExample(null);
    setProjectPanel(null);
    setProjectNeedsLogin(false);
    setProjectMessage(id ? `Proyecto abierto: ${nombre}.` : "");
  }

  async function loadSavedProject(id: string) {
    if (!canReplaceProject()) return;

    await runProjectAction(async () => {
      const response = await openProject(id);
      if ("error" in response && response.error) return showProjectError(response.error);
      replaceProject(response.contenido, id, response.nombre);
    });
  }

  async function importPhoto(file: File) {
    if (file.size > 8 * 1024 * 1024) {
      setMessage("La foto debe pesar 8 MB o menos.");
      return;
    }
    setImporting(true);
    setMessage("Analizando la foto del protoboard…");
    try {
      // El analizador local encuentra el protoboard y los cables; SAM 3 (Modal) identifica los componentes.
      // Se lanzan a la vez para no sumar sus tiempos.
      const form = new FormData();
      form.set("photo", file);
      const mapperRequest = fetch("/api/protoboard", { method: "POST", body: form }).then(async response => {
        const body: PhotoAnalysis<PhotoWire> = await response.json();
        if (!response.ok) throw new Error(body.error ?? "No se pudo analizar la foto.");
        return body;
      });
      let calibrated = false;
      const samRequest = analyzeWithSam(file, seconds => {
        if (calibrated) setMessage(`Protoboard analizado. Identificando componentes con SAM 3… ${seconds} s (la primera foto puede tardar más)`);
      })
        .catch(() => null);
      const analysis = await mapperRequest;
      calibrated = analysis.breadboard;
      if (!analysis.breadboard && !analysis.components.some(item => item.external && kindFromDinoLabel(item.label))) {
        setMessage(analysis.error ?? "No se detectó un protoboard. Prueba con una foto donde se vea completo.");
        return;
      }
      if (analysis.breadboard) setMessage("Protoboard encontrado. Identificando componentes con SAM 3…");
      const sam = analysis.breadboard ? await samRequest : null;
      const preview = { url: URL.createObjectURL(file), sam, analysis };
      const grid = analysis.columns;
      const detectedColumnCount = grid?.length ?? BB_COLUMNS;
      const detectedSectionCount = Math.ceil(detectedColumnCount / BB_COLUMNS);

      const fromSam = sam ? projectSamComponents(sam, analysis) : null;
      const local = fromSam && sam ? complementaryDetections(sam, analysis) : analysis.components;
      const detections: DetectedPart[] = [...(fromSam ?? []), ...local.map((item): DetectedPart => ({
        x: item.x, y: item.y, kind: kindFromDinoLabel(item.label), confidence: null, vertical: item.vertical, external: item.external,
      }))].filter(item => item.kind && item.kind in specs);
      const placements = detections.map(item => {
        const { x, y, kind, external } = item;
        const mount = !external && analysis.holes && (kind === "resistor" || kind === "switch")
          ? calibratedPhotoMount(x, y, analysis.holes) : null;
        const column = mount?.column ?? (grid ? photoColumn(x, grid) : 0);
        const section = Math.max(0, Math.min(detectedSectionCount - 1, Math.floor((column + 0.5) / BB_COLUMNS)));
        return {
          ...item, section,
          localX: mount || grid ? bbX(column - section * BB_COLUMNS + 1) / BB_W : x,
          localY: mount ? mount.y / BB_H : y,
        };
      });
      const usedSections = new Set(placements.filter(item => !item.external).map(item => item.section));

      const connections = new Map<string, { from: NonNullable<ReturnType<typeof splitPhotoHole>>; to: NonNullable<ReturnType<typeof splitPhotoHole>>; route: PhotoRoute; color?: string }>();
      for (const wire of analysis.wires ?? []) {
        const { fromHole, toHole } = wire;
        if (!fromHole || !toHole || fromHole === toHole) continue;
        const from = splitPhotoHole(fromHole, BB_COLUMNS, detectedColumnCount);
        const to = splitPhotoHole(toHole, BB_COLUMNS, detectedColumnCount);
        if (from && to && BB_HOLE.has(from.hole) && BB_HOLE.has(to.hole)) {
          connections.set([fromHole, toHole].sort().join("/"), { from, to, route: wire, color: wire.color });
          usedSections.add(from.section);
          usedSections.add(to.section);
        }
      }
      const columnCount = retainedPhotoColumns(detectedColumnCount, BB_COLUMNS, usedSections);
      const sectionCount = analysis.breadboard ? Math.ceil(columnCount / BB_COLUMNS) : 0;
      let bridgeCount = 0;
      for (const { afterColumn, rail } of analysis.railBridges ?? []) {
        const from = splitPhotoHole(`${rail}${afterColumn}`, BB_COLUMNS, columnCount);
        const to = splitPhotoHole(`${rail}${afterColumn + 1}`, BB_COLUMNS, columnCount);
        if (!from || !to || from.section === to.section || !BB_HOLE.has(from.hole) || !BB_HOLE.has(to.hole)) continue;
        const key = `rail/${rail}/${afterColumn}`;
        connections.set(key, { from, to, route: { from: { x: 0, y: 0 }, to: { x: 1, y: 0 }, via: [] }, color: rail.endsWith("+") ? "#d8433f" : "#2c6fd1" });
        bridgeCount++;
      }
      setCircuit(current => {
        const currentWidth = current.width ?? 960;
        const step = BB_W + 8;
        const groupWidth = BB_W + (sectionCount - 1) * step;
        const firstX = !grid ? 480 : BB_W / 2 + (current.parts.length
          ? currentWidth + 24
          : Math.max(24, (currentWidth - groupWidth) / 2));
        const externalParts = detections.filter(item => item.external);
        const boardRight = sectionCount ? firstX + (sectionCount - 1) * step + BB_W / 2 : 0;
        const externalStart = Math.max(boardRight, current.parts.length ? currentWidth : 0) + 24;
        const width = Math.max(currentWidth, boardRight + 24, externalParts.reduce(
          (edge, item) => edge + 2 * partHalfSize(item.kind as Kind, 0)[0] + 24, externalStart,
        ));
        const next = [...current.parts];
        const boards = Array.from({ length: sectionCount }, (_, index) => {
          const board = makePart(next, "breadboard", firstX + index * step, 280, width);
          const section = grid ? {
            ...board,
            photoColumns: { start: index * BB_COLUMNS + 1, end: Math.min((index + 1) * BB_COLUMNS, columnCount) },
          } : board;
          next.push(section);
          return section;
        });
        let externalX = externalStart;
        for (const { x, y, kind, confidence, samType, vertical, external, section, localX, localY } of placements) {
          if (external) {
            const [halfWidth] = partHalfSize(kind as Kind, 0);
            const part = makePart(next, kind as Kind, externalX + halfWidth, (y + 0.5) * 560, width);
            next.push({ ...part, photo: { board: "", x, y, confidence, samType, external: true } });
            externalX += 2 * halfWidth + 24;
            continue;
          }
          const board = boards[section];
          const part: Part = {
            ...makePart(next, kind as Kind, board.x + localX * BB_W, board.y + localY * BB_H, width),
            vertical: kind === "resistor" && vertical,
            photo: { board: board.id, x: localX, y: localY, confidence, samType },
          };
          next.push(mountImportedPart(part, board, width));
        }
        const imported = Array.from(connections, ([key, { from, to, route, color }]) => ({
          id: `${boards[0].id}/${key}`,
          from: { componentId: boards[from.section].id, terminalId: from.hole },
          to: { componentId: boards[to.section].id, terminalId: to.hole },
          photoRoute: route,
          color,
        }));
        return { parts: next, wires: [...current.wires, ...imported], width };
      });
      setPhoto(preview);
      setShowPhoto(false);
      setSelectedIds([]);
      setSelectedWireIds([]);
      setPendingTerminal(null);
      setSimulating(false);
      setView("2d");
      const note = grid ? `${columnCount} columnas repartidas en ${sectionCount} protoboards, con ${bridgeCount} puentes de riel según las líneas visibles. ` : "";
      const cableCount = connections.size - bridgeCount;
      const unresolved = (analysis.wires ?? []).filter(wire => !wire.fromHole || !wire.toHole).length;
      const wireNote = unresolved ? ` ${unresolved} trazos quedaron sin confirmar porque falta ubicar al menos un extremo.` : "";
      const calibrationNote = analysis.breadboard ? "" : (analysis.error ?? "No se pudo calibrar el protoboard.") + " ";
      setMessage(calibrationNote + note + (fromSam
        ? `Borrador de foto: ${detections.length} piezas propuestas por SAM y el analizador local. ${cableCount} cables con ambos extremos ubicados.${wireNote} Revisa las piezas faltantes, los valores y el cableado antes de simular.`
        : `Borrador de foto sin SAM 3: ${detections.length} piezas propuestas por el analizador local y ${cableCount} cables con ambos extremos ubicados.${wireNote} Revisa el plano antes de simular.`));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "No se pudo importar la foto.");
    } finally {
      setImporting(false);
    }
  }

  // Cambia el tipo de un componente importado y lo vuelve a encajar en los agujeros.
  function retypeDetected(id: string, kind: Kind) {
    const old = parts.find(part => part.id === id);
    const board = old?.photo && parts.find(part => part.id === old.photo!.board);
    if (!old?.photo || old.kind === kind || (!board && !old.photo.external)) return;
    const rest = parts.filter(part => part.id !== id);
    const freshPart = {
      ...makePart(rest, kind, board ? board.x + old.photo.x * BB_W : old.x, board ? board.y + old.photo.y * BB_H : old.y, canvasWidth),
      photo: { ...old.photo, corrected: true },
    };
    const fresh = board ? mountImportedPart(freshPart, board, canvasWidth) : freshPart;
    setCircuit(current => ({
      ...current,
      parts: [...current.parts.filter(part => part.id !== id), fresh],
      wires: current.wires.filter(wire => wire.from.componentId !== id && wire.to.componentId !== id),
    }));
    setSelectedIds([fresh.id]);
    setSimulating(false);
    setMessage(`${id} ahora es ${specs[kind].name} (${fresh.id}).`);
  }
  function connectTerminal(ref: TerminalRef) {
    setSelectedIds([ref.componentId]);
    setSelectedWireIds([]);
    setSimulating(false);
    if (!pendingTerminal) {
      setPendingTerminal(ref);
      const hole = parts.some(part => part.id === ref.componentId && part.kind === "breadboard");
      setMessage(`${hole ? `Agujero ${holeName(ref.terminalId)} seleccionado` : `Terminal ${ref.terminalId} seleccionada`}. Elige otra terminal para conectar.`);
      return;
    }
    if (pendingTerminal.componentId === ref.componentId && pendingTerminal.terminalId === ref.terminalId) {
      setPendingTerminal(null);
      setMessage("Conexión cancelada.");
      return;
    }
    const duplicate = wires.some(wire =>
      (wire.from.componentId === pendingTerminal.componentId && wire.from.terminalId === pendingTerminal.terminalId && wire.to.componentId === ref.componentId && wire.to.terminalId === ref.terminalId) ||
      (wire.to.componentId === pendingTerminal.componentId && wire.to.terminalId === pendingTerminal.terminalId && wire.from.componentId === ref.componentId && wire.from.terminalId === ref.terminalId),
    );
    setPendingTerminal(null);
    if (duplicate) {
      setMessage("Esas terminales ya están conectadas.");
      return;
    }
    setWires(current => [...current, { id: nextWireId(current), from: pendingTerminal, to: ref }]);
    setMessage("Cable conectado. Sigue con el circuito o simúlalo.");
  }

  function checkCircuit(): NonNullable<ProjectCircuit["simulation"]> {
    const electricalParts = parts.flatMap(part => {
      const { kind } = part;
      return kind === "microchip" || kind === "arduino-uno-r3" || kind === "esp32-devkit-v1" ? [] : [{ ...part, kind }];
    });
    const contacts = directContacts.map((contact, index) => ({ ...contact, id: `contact-${index + 1}` }));
    const { result: checked, avisos } = simularCircuito(electricalParts, [...wires, ...contacts]);
    const measurements = checked?.components ?? [];
    const failures = detectCircuitFailures(parts, measurements);
    return {
      success: checked?.success === true,
      observations: [
        ...Object.entries(failures).map(([id, failure]) => `Posible fallo en ${id}: ${FALLA_NOMBRE[failure]} según la simulación.`),
        ...avisos.map(({ mensaje }) => mensaje),
      ],
      readings: measurements.map(({ componentId, voltage, current }) => ({ componentId, voltage, current })),
    };
  }

  function changePart(partId: string, update: Partial<Part>, group?: symbol) {
    setParts(current => current.map(part => part.id === partId ? { ...part, ...update } : part), group);
    if (update.on !== undefined || update.position !== undefined) {
      if (simulating) setMessage(null);
      else setMessage("Control ajustado. Pulsa Simular para ver las lecturas.");
      return;
    }
    setSimulating(false);
    setMessage("Circuito modificado. Simula de nuevo para ver las lecturas.");
  }

  function pressPushButton(partId: string, pressed: boolean) {
    setEditor(current => {
      const part = current.layout.parts.find(item => item.id === partId);
      if (!part || part.on === pressed) return current;
      return {
        ...current,
        layout: { ...current.layout, parts: current.layout.parts.map(item => item.id === partId ? { ...item, on: pressed } : item) },
        future: [],
        group: undefined,
      };
    });
    if (simulating) setMessage(null);
    else setMessage("Control ajustado. Pulsa Simular para ver las lecturas.");
  }

  function rotatePart(partId: string) {
    setParts(current => current.map(part => {
      if (part.id !== partId) return part;
      const rotation = ((part.rotation + 1) % 4) as Part["rotation"];
      return { ...part, ...clampTo(part.kind, part.x, part.y, rotation), rotation };
    }));
    setSimulating(false);
    setMessage("Componente girado. Simula de nuevo para ver las lecturas.");
  }
  function movePart(partId: string, x: number, y: number, group?: symbol, boardAttachments?: ReadonlySet<string>) {
    setParts(current => {
      const part = current.find(item => item.id === partId);
      if (!part) return current;
      let point = snapToBoard(part, x, y, current, canvasWidth);
      if (part.kind === "breadboard") {
        const attachedIds = boardAttachments ?? componentsMountedOnBoard(part.id, current);
        const attachedParts = current.filter(item => attachedIds.has(item.id));
        if (attachedParts.length) {
          let minX = -Infinity;
          let maxX = Infinity;
          let minY = -Infinity;
          let maxY = Infinity;
          for (const attached of attachedParts) {
            const [halfWidth, halfHeight] = partHalfSize(attached.kind, attached.rotation);
            minX = Math.max(minX, halfWidth - attached.x);
            maxX = Math.min(maxX, canvasWidth - halfWidth - attached.x);
            minY = Math.max(minY, halfHeight - attached.y);
            maxY = Math.min(maxY, 560 - halfHeight - attached.y);
          }
          point = {
            x: part.x + Math.max(minX, Math.min(maxX, point.x - part.x)),
            y: part.y + Math.max(minY, Math.min(maxY, point.y - part.y)),
          };
        }
        const dx = point.x - part.x;
        const dy = point.y - part.y;
        if (dx === 0 && dy === 0) return current;
        return current.map(item => item === part
          ? { ...item, ...point }
          : attachedIds.has(item.id) ? { ...item, x: item.x + dx, y: item.y + dy } : item);
      }
      if (point.x === part.x && point.y === part.y) return current;
      return current.map(item => item === part ? { ...item, ...point } : item);
    }, group);
    setSimulating(false);
    setMessage("Circuito modificado. Simula de nuevo para ver las lecturas.");
  }

  // A screen point in canvas units, through whichever view is showing; null outside it.
  function canvasPoint(clientX: number, clientY: number): [number, number] | null {
    if (view === "3d") return locate3d.current?.(clientX, clientY) ?? null;
    const point = svgPoint(clientX, clientY);
    return point && point.x >= 0 && point.x <= canvasWidth && point.y >= 0 && point.y <= 560
      ? [point.x, point.y] : null;
  }

  function svgPoint(clientX: number, clientY: number) {
    const matrix = svgRef.current?.getScreenCTM();
    return matrix ? new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse()) : null;
  }

  function canvasFraction(clientX: number, clientY: number) {
    const matrix = svgRef.current?.getScreenCTM();
    if (!matrix) return { x: 0.5, y: 0.5 };
    const topLeft = new DOMPoint(canvasViewX, canvasViewY).matrixTransform(matrix);
    const bottomRight = new DOMPoint(canvasViewX + canvasViewWidth, canvasViewY + canvasViewHeight).matrixTransform(matrix);
    return {
      x: (clientX - topLeft.x) / (bottomRight.x - topLeft.x),
      y: (clientY - topLeft.y) / (bottomRight.y - topLeft.y),
    };
  }

  function changeCanvasZoom(scale: number, clientX?: number, clientY?: number) {
    const nextScale = Math.max(1, Math.min(3, scale));
    const point = clientX !== undefined && clientY !== undefined ? svgPoint(clientX, clientY) : null;
    const anchor = point ?? { x: canvasViewX + canvasViewWidth / 2, y: canvasViewY + canvasViewHeight / 2 };
    const fraction = point && clientX !== undefined && clientY !== undefined ? canvasFraction(clientX, clientY) : { x: 0.5, y: 0.5 };
    const width = canvasWidth / nextScale;
    const height = 560 / nextScale;
    const x = anchor.x - fraction.x * width;
    const y = anchor.y - fraction.y * height;
    setCanvasZoom({
      scale: nextScale,
      centerX: Math.max(width / 2, Math.min(canvasWidth - width / 2, x + width / 2)),
      centerY: Math.max(height / 2, Math.min(560 - height / 2, y + height / 2)),
    });
  }

  function startCanvasPinch(event: PointerEvent<SVGSVGElement>) {
    const pointers = canvasPointers.current;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (event.button === 2 || (event.button === 0 && event.shiftKey)) {
      const horizontalOnly = event.button === 0 && event.shiftKey;
      const active = !horizontalOnly;
      canvasPan.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        centerX: canvasZoom.centerX,
        centerY: canvasZoom.centerY,
        horizontalOnly,
        active,
      };
      if (active) {
        event.preventDefault();
        event.stopPropagation();
        cancelBoxSelection();
        finishDrag();
        event.currentTarget.setPointerCapture(event.pointerId);
      }
    }
    if (pointers.size < 2) return;
    event.preventDefault();
    event.stopPropagation();
    canvasPan.current = null;
    if (!canvasPinch.current) {
      finishDrag();
      cancelBoxSelection();
      for (const pointerId of pointers.keys()) event.currentTarget.setPointerCapture(pointerId);
      const [first, second] = [...pointers.values()];
      const midpoint = { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
      const anchor = svgPoint(midpoint.x, midpoint.y);
      if (!anchor) return;
      canvasPinch.current = {
        distance: Math.hypot(first.x - second.x, first.y - second.y),
        scale: canvasZoom.scale,
        anchor,
      };
    }
  }

  function moveCanvasPinch(event: PointerEvent<SVGSVGElement>) {
    const pointers = canvasPointers.current;
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const pan = canvasPan.current;
    if (pan?.pointerId === event.pointerId) {
      if (!pan.active && Math.hypot(event.clientX - pan.startX, event.clientY - pan.startY) > 4) {
        pan.active = true;
        cancelBoxSelection();
        finishDrag();
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      if (!pan.active) return;
      event.preventDefault();
      event.stopPropagation();
      const matrix = event.currentTarget.getScreenCTM();
      if (!matrix) return;
      const topLeft = new DOMPoint(canvasViewX, canvasViewY).matrixTransform(matrix);
      const bottomRight = new DOMPoint(canvasViewX + canvasViewWidth, canvasViewY + canvasViewHeight).matrixTransform(matrix);
      const dx = -(event.clientX - pan.startX) * canvasViewWidth / (bottomRight.x - topLeft.x);
      const dy = pan.horizontalOnly ? 0 : -(event.clientY - pan.startY) * canvasViewHeight / (bottomRight.y - topLeft.y);
      setCanvasZoom({
        ...canvasZoom,
        centerX: Math.max(canvasViewWidth / 2, Math.min(canvasWidth - canvasViewWidth / 2, pan.centerX + dx)),
        centerY: Math.max(canvasViewHeight / 2, Math.min(560 - canvasViewHeight / 2, pan.centerY + dy)),
      });
      return;
    }
    const pinch = canvasPinch.current;
    if (!pinch || pointers.size < 2) return;
    event.preventDefault();
    event.stopPropagation();
    const [first, second] = [...pointers.values()];
    const distance = Math.hypot(first.x - second.x, first.y - second.y);
    const scale = Math.max(1, Math.min(3, pinch.scale * distance / Math.max(1, pinch.distance)));
    const midpointX = (first.x + second.x) / 2;
    const midpointY = (first.y + second.y) / 2;
    const fraction = canvasFraction(midpointX, midpointY);
    const width = canvasWidth / scale;
    const height = 560 / scale;
    const x = pinch.anchor.x - fraction.x * width;
    const y = pinch.anchor.y - fraction.y * height;
    setCanvasZoom({
      scale,
      centerX: Math.max(width / 2, Math.min(canvasWidth - width / 2, x + width / 2)),
      centerY: Math.max(height / 2, Math.min(560 - height / 2, y + height / 2)),
    });
  }

  function endCanvasPinch(event: PointerEvent<SVGSVGElement>) {
    const pan = canvasPan.current;
    if (pan?.pointerId === event.pointerId) {
      if (pan.active) {
        event.preventDefault();
        event.stopPropagation();
      }
      canvasPan.current = null;
    }
    if (canvasPinch.current) {
      event.preventDefault();
      event.stopPropagation();
    }
    canvasPointers.current.delete(event.pointerId);
    if (canvasPointers.current.size < 2) canvasPinch.current = null;
  }

  // Tray tiles: a press that travels becomes a drag onto the canvas; a press that doesn't is a plain click.
  function trayDown(event: PointerEvent<HTMLButtonElement>, kind: Kind) {
    if (event.button !== 0) return;
    skipClick.current = false;
    trayDrag.current = { kind, x: event.clientX, y: event.clientY, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function trayMove(event: PointerEvent<HTMLButtonElement>) {
    const drag = trayDrag.current;
    if (!drag || (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5)) return;
    drag.moved = true;
    setGhost({ kind: drag.kind, x: event.clientX, y: event.clientY, over: canvasPoint(event.clientX, event.clientY) !== null });
  }

  function trayUp(event: PointerEvent<HTMLButtonElement>) {
    const drag = trayDrag.current;
    trayDrag.current = null;
    setGhost(null);
    if (!drag?.moved) return;
    skipClick.current = true;
    const at = canvasPoint(event.clientX, event.clientY);
    if (at) addPart(drag.kind, at);
    else setMessage("Suelta el componente dentro del área de trabajo.");
  }

  function trayCancel() {
    trayDrag.current = null;
    setGhost(null);
  }

  function examplePointerDown(event: PointerEvent<HTMLButtonElement>, index: number) {
    if (event.button !== 0) return;
    exampleDrag.current = { index, x: event.clientX, y: event.clientY, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function examplePointerMove(event: PointerEvent<HTMLButtonElement>) {
    const drag = exampleDrag.current;
    if (!drag || (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5)) return;
    drag.moved = true;
    setExampleGhost({ index: drag.index, x: event.clientX, y: event.clientY, over: canvasPoint(event.clientX, event.clientY) !== null });
  }

  function examplePointerUp(event: PointerEvent<HTMLButtonElement>) {
    const drag = exampleDrag.current;
    exampleDrag.current = null;
    setExampleGhost(null);
    if (!drag?.moved) return;
    skipExampleClick.current = true;
    if (canvasPoint(event.clientX, event.clientY)) {
      loadExample(drag.index);
      setSelectedExample(drag.index);
      setLibraryTab("Ejemplos");
    } else setMessage("Suelta el ejemplo dentro del área de trabajo.");
  }

  function examplePointerCancel() {
    exampleDrag.current = null;
    setExampleGhost(null);
  }
  function selectPart(id: string, extend = false) {
    setSelectedWireIds([]);
    setSelectedIds(current => {
      if (!extend) return [id];
      return current.includes(id) ? current.filter(item => item !== id) : [...current, id];
    });
  }

  function selectWire(id: string, extend = false) {
    setSelectedIds([]);
    setSelectedWireIds(current => {
      if (!extend) return [id];
      return current.includes(id) ? current.filter(item => item !== id) : [...current, id];
    });
    setMessage("Cable seleccionado. Pulsa Supr o Backspace para eliminarlo.");
  }

  function selectionPoint(event: PointerEvent<SVGSVGElement>): CanvasPoint | null {
    const matrix = event.currentTarget.getScreenCTM();
    if (!matrix) return null;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return { x: Math.max(0, Math.min(canvasWidth, point.x)), y: Math.max(0, Math.min(560, point.y)) };
  }

  function getSelectionBox(event: PointerEvent<SVGSVGElement>, drag: NonNullable<typeof selectionDrag.current>): SelectionBox | null {
    if (Math.hypot(event.clientX - drag.clientX, event.clientY - drag.clientY) < 4) return null;
    const point = selectionPoint(event);
    if (!point) return null;
    const { x, y } = point;
    const { start } = drag;
    return { x: Math.min(start.x, x), y: Math.min(start.y, y), width: Math.abs(x - start.x), height: Math.abs(y - start.y) };
  }

  function startBoxSelection(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0 || !event.isPrimary || selectionDrag.current) return;
    const target = event.target as Element;
    const boardId = event.shiftKey ? target.closest("[data-selection-board]")?.getAttribute("data-selection-board") ?? null : null;
    if (!boardId && target !== event.currentTarget && !target.hasAttribute("data-selection-background")) return;
    const start = selectionPoint(event);
    if (!start) return;
    selectionDrag.current = { pointerId: event.pointerId, start, clientX: event.clientX, clientY: event.clientY, extend: event.shiftKey, boardId };
    event.currentTarget.setPointerCapture(event.pointerId);
    canvasRef.current?.focus({ preventScroll: true });
  }

  function moveBoxSelection(event: PointerEvent<SVGSVGElement>) {
    const drag = selectionDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setSelectionBox(getSelectionBox(event, drag));
  }

  function cancelBoxSelection() {
    selectionDrag.current = null;
    setSelectionBox(null);
  }

  function finishBoxSelection(event: PointerEvent<SVGSVGElement>) {
    const drag = selectionDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    cancelBoxSelection();
    const box = getSelectionBox(event, drag);
    if (!box) {
      if (drag.boardId) selectPart(drag.boardId, true);
      else if (!drag.extend) {
        setSelectedIds([]);
        setSelectedWireIds([]);
      }
      return;
    }
    const inside = parts.filter(part => {
      // Include the board only when the rectangle encloses it.
      const [halfWidth, halfHeight] = part.kind === "breadboard"
        ? partHalfSize(part.kind, part.rotation)
        : [0, 0];
      return part.x - halfWidth >= box.x && part.x + halfWidth <= box.x + box.width
        && part.y - halfHeight >= box.y && part.y + halfHeight <= box.y + box.height;
    }).map(part => part.id);
    setSelectedWireIds([]);
    setSelectedIds(current => drag.extend ? [...new Set([...current, ...inside])] : inside);
  }

  function startDrag(event: PointerEvent<SVGGElement>, part: Part) {
    if (event.button !== 0 || (event.target as Element).closest(".terminal-button")) return;
    if ((event.target as Element).closest(".component-control")) {
      selectPart(part.id, event.shiftKey);
      return;
    }
    if (event.shiftKey && part.kind === "breadboard") return;
    event.currentTarget.focus();
    selectPart(part.id, event.shiftKey);
    if (event.shiftKey) return;
    const point = svgPoint(event.clientX, event.clientY);
    if (!point) return;
    dragOffset.current = [part.x - point.x, part.y - point.y];
    dragGroup.current = Symbol();
    boardDragAttachments.current = part.kind === "breadboard" ? componentsMountedOnBoard(part.id, parts) : null;
    setDragging(part.id);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onDrag(event: PointerEvent<SVGGElement>, partId: string) {
    if (dragging !== partId) return;
    const point = svgPoint(event.clientX, event.clientY);
    if (point) movePart(partId, point.x + dragOffset.current[0], point.y + dragOffset.current[1], dragGroup.current, boardDragAttachments.current ?? undefined);
  }

  function finishDrag() {
    dragGroup.current = undefined;
    boardDragAttachments.current = null;
    setDragging(null);
  }

  function removeSelected() {
    if (!selectedIds.length && !selectedWireIds.length) {
      if (!parts.length && !wires.length) return;
      setEditor(current => ({
        ...recordEdit(current, { ...current.layout, parts: [], wires: [], width: 960 }),
        selectedIds: [],
      }));
      setSelectedWireIds([]);
      setPendingTerminal(null);
      setSimulating(false);
      setGuidedExample(null);
      setMessage("Área de trabajo limpiada.");
      return;
    }
    const ids = new Set(selectedIds);
    const wireIds = new Set(selectedWireIds);
    const count = ids.size + wireIds.size;
    setCircuit(current => ({
      ...current,
      parts: current.parts.filter(part => !ids.has(part.id)),
      wires: current.wires.filter(wire =>
        !wireIds.has(wire.id) && !ids.has(wire.from.componentId) && !ids.has(wire.to.componentId)),
    }));
    setSelectedIds([]);
    setSelectedWireIds([]);
    setPendingTerminal(current => current && ids.has(current.componentId) ? null : current);
    setSimulating(false);
    setMessage(count === 1 ? "Objeto eliminado." : `${count} objetos eliminados.`);
  }

  function restoreHistory(redo: boolean) {
    if (redo ? !future.length : !past.length) return;
    setEditor(current => {
      const layout = redo ? current.future[0] : current.past.at(-1);
      if (!layout) return current;
      return {
        layout,
        past: redo ? [...current.past, current.layout] : current.past.slice(0, -1),
        future: redo ? current.future.slice(1) : [current.layout, ...current.future],
        selectedIds: [],
      };
    });
    setSelectedWireIds([]);
    setPendingTerminal(null);
    setSimulating(false);
    setMessage(redo ? "Cambio rehecho." : "Cambio deshecho.");
    canvasRef.current?.focus({ preventScroll: true });
  }

  function copySelected(cut: boolean) {
    const ids = new Set(selectedIds);
    clipboard.current = {
      parts: parts.filter(part => ids.has(part.id)),
      wires: wires.filter(wire => ids.has(wire.from.componentId) && ids.has(wire.to.componentId)),
    };
    if (cut) removeSelected();
    setMessage(cut ? "Selección cortada." : "Selección copiada.");
    canvasRef.current?.focus({ preventScroll: true });
  }

  function pasteSelected() {
    const copied = clipboard.current;
    if (!copied?.parts.length) return;
    setEditor(current => {
      const { layout, selectedIds } = pasteLayout(current.layout, copied);
      return { ...recordEdit(current, layout), selectedIds };
    });
    setSelectedWireIds([]);
    setPendingTerminal(null);
    setSimulating(false);
    setMessage("Selección pegada.");
    canvasRef.current?.focus({ preventScroll: true });
  }

  function handleShortcut(event: KeyboardEvent<HTMLElement>) {
    if (event.defaultPrevented || event.repeat || event.altKey
      || (event.target as Element).closest("input, textarea, select, [contenteditable]")) return;
    const key = event.key.toLowerCase();
    const modifier = event.ctrlKey || event.metaKey;
    if (key === "escape") {
      cancelBoxSelection();
      setSelectedIds([]);
      setSelectedWireIds([]);
      setPendingTerminal(null);
    }
    if (dragGroup.current) return;
    if (modifier && (key === "z" || key === "y")) {
      event.preventDefault();
      restoreHistory(key === "y" || event.shiftKey);
    } else if (modifier && key === "a") {
      event.preventDefault();
      setSelectedIds(parts.map(part => part.id));
      setSelectedWireIds([]);
    } else if (modifier && (key === "x" || key === "c") && selectedIds.length) {
      event.preventDefault();
      copySelected(key === "x");
    } else if (modifier && key === "v" && clipboard.current?.parts.length) {
      event.preventDefault();
      pasteSelected();
    }
  }

  function renderPart(part: Part) {
    const componentResult = result?.components.find(component => component.componentId === part.id);
    const active = part.kind === "dc-motor" ? Number(componentResult?.measurements?.rpm) > 0 : part.kind === "active-buzzer" ? Boolean(componentResult?.measurements?.active) : false;
    const scale = part.kind === "breadboard" ? 1 : COMPONENT_SCALE;
    const isSelected = selectedIds.includes(part.id);
    const terminals = specs[part.kind].terminals;
    const angle = (part.rotation * 90) + (part.vertical ? 90 : 0);
    return <g key={part.id} data-selection-board={part.kind === "breadboard" ? part.id : undefined} className={`placed-part${isSelected ? " part-selected" : ""}${dragging === part.id ? " part-dragging" : ""}`} transform={`translate(${part.x} ${part.y}) rotate(${angle}) scale(${scale})`} onPointerDown={event => startDrag(event, part)} onPointerMove={event => onDrag(event, part.id)} onPointerUp={finishDrag} onPointerCancel={finishDrag} onLostPointerCapture={finishDrag} onKeyDown={event => {
      if (event.target !== event.currentTarget) return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        selectPart(part.id, event.shiftKey);
      }
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) {
        event.preventDefault();
        const delta = event.shiftKey ? 20 : 8;
        movePart(part.id, part.x + (event.key === "ArrowRight" ? delta : event.key === "ArrowLeft" ? -delta : 0), part.y + (event.key === "ArrowDown" ? delta : event.key === "ArrowUp" ? -delta : 0));
      }
    }} tabIndex={0} role="group" aria-label={`${specs[part.kind].name} ${part.id}${isSelected ? ", seleccionado" : ""}. Pulsa Enter para seleccionar y usa flechas para mover`}>
      {part.kind === "breadboard"
        ? <BreadboardArt pending={pendingTerminal?.componentId === part.id ? pendingTerminal.terminalId : null} />
        : <ComponentArt part={part} lit={ledStates.get(part.id) === "encendido"} burnt={ledStates.get(part.id) === "quemado"} active={active}
          onSwitchToggle={() => changePart(part.id, { on: !part.on })}
          onPushButtonChange={pressed => pressPushButton(part.id, pressed)}
          onPotentiometerChange={(position, group) => changePart(part.id, { position }, group)} />}
      {part.photoColumns && <text className="bb-print" y="0">Foto · columnas {part.photoColumns.start}–{part.photoColumns.end}</text>}
      {terminals.map(item => <line key={`lead-${item.id}`} className="component-lead" x1={item.ax} y1={item.ay} x2={item.x} y2={item.y} />)}
      {terminals.map(item => {
        const pending = pendingTerminal?.componentId === part.id && pendingTerminal.terminalId === item.id;
        const connected = directContacts.some(contact => contact.from.componentId === part.id && contact.from.terminalId === item.id);
        return <g key={item.id} className={`terminal-button${pending ? " terminal-pending" : ""}${connected ? " terminal-connected" : ""}`} transform={`translate(${item.x} ${item.y})`} onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); connectTerminal({ componentId: part.id, terminalId: item.id }); }} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.stopPropagation(); connectTerminal({ componentId: part.id, terminalId: item.id }); } }} tabIndex={0} role="button" aria-label={`Conectar terminal ${item.id} de ${specs[part.kind].name} ${part.id}`}>
          <circle r={isBoard(part.kind) ? 13 : 40} className="terminal-hit" /><circle r="5" className="terminal-dot" /><text className="terminal-label" x={item.labelX} y={item.labelY} textAnchor={item.anchor}>{item.name ?? item.id}</text>
        </g>;
      })}
      {componentResult && <text className="component-readout" x="0" y="90">{(componentResult.voltage).toFixed(2)} V · {(componentResult.current * 1000).toFixed(1)} mA</text>}
    </g>;
  }

  function controlLabel(part: Part) {
    switch (part.kind) {
      case "battery": return "Voltaje";
      case "resistor": return "Resistencia";
      case "led": case "diode": return "Caída directa";
      case "capacitor": return "Capacitancia";
      case "inductor": return "Inductancia";
      case "potentiometer": return "Resistencia total";
      case "ldr": return "Iluminación";
      case "ultrasonic": return "Distancia";
      case "dc-motor": case "active-buzzer": return "Voltaje nominal";
      case "transistor": return "Ganancia β";
      default: return "";
    }
  }

  return (
    <>
    <main className="playground">
      <section className="intro">
        <h1>Arma tu circuito</h1>
        <p>Agrega componentes, conecta sus terminales y descubre qué pasa al cerrar el circuito.</p>
      </section>

      <section className="workspace" aria-label="Constructor de circuitos" onKeyDown={handleShortcut}>
        <div className="work-topbar">
          <div className="work-title"><span className="live-dot" /> Área de trabajo</div>
          <div className="work-controls">
            <button type="button" className="import-photo-button" disabled={projectBusy || importing} onClick={() => {
              setProjectMessage("");
              setProjectNeedsLogin(false);
              setProjectPanel("save");
            }}>Guardar proyecto</button>
            <button type="button" className="import-photo-button" disabled={projectBusy || importing} onClick={() => void showProjects()}>Mis proyectos</button>
            <input ref={photoInput} type="file" accept=".jpg,.jpeg,.png,.bmp,.webp" hidden onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void importPhoto(file);
            }} />
            <button type="button" className="import-photo-button" disabled={importing || projectBusy} onClick={() => photoInput.current?.click()}>
              {importing ? "Analizando…" : "Importar foto"}
            </button>
            {/* <button type="button" className="photo-toggle" aria-pressed={showPhoto} disabled={!photo} onClick={() => setShowPhoto(value => !value)}
              title="Alterna entre el plano y la foto con la segmentación de SAM 3">
              Ver foto segmentada
            </button> */}
            <button type="button" className="remove-button" onClick={() => {
              removeSelected();
              canvasRef.current?.focus();
            }} title="Mayús + clic para seleccionar varios objetos. Retroceso o Supr para eliminar.">
            {selectedIds.length + selectedWireIds.length > 0
              ? `Eliminar (${selectedIds.length + selectedWireIds.length})`
              : "Limpiar área"}
            </button>
            <div className="view-toggle" role="group" aria-label="Vista del área de trabajo">
              {(["2d", "3d"] as const).map(option => <button key={option} aria-pressed={!showPhoto && view === option} onClick={() => { setView(option); setShowPhoto(false); }}>{option.toUpperCase()}</button>)}
            </div>
            <button type="button" className="code-open-button" aria-pressed={libraryTab === "Código"} onClick={() => setLibraryTab(libraryTab === "Código" ? "Componentes" : "Código")}>Código</button>
            <button className="run-button" onClick={() => {
              setSimulating(!simulating);
              setMessage(simulating ? "Simulación detenida." : null);
            }} disabled={!parts.length}><span aria-hidden="true">{simulating ? "■" : "▶"}</span> {simulating ? "Detener" : "Simular"}</button>
          </div>
        </div>

        {(projectPanel || projectMessage) && (
          <div className="project-panel">
            {projectPanel === "save" && (
              <form onSubmit={event => { event.preventDefault(); void saveCurrentProject(); }}>
                <label htmlFor="project-name">Nombre del proyecto</label>
                <input id="project-name" value={projectName} maxLength={120} required onChange={event => setProjectName(event.target.value)} />
                <button className="import-photo-button" disabled={projectBusy || importing}>Guardar</button>
              </form>
            )}
            {projectPanel === "list" && (
              <div>
                <h2>Mis proyectos</h2>
                <button type="button" className="import-photo-button" disabled={projectBusy || importing} onClick={() => {
                  if (canReplaceProject()) replaceProject(initialCircuit, null, "");
                }}>Nuevo proyecto</button>
                {projectBusy ? <p>Cargando…</p> : projects.length > 0 ? (
                  <ul>{projects.map(project => (
                    <li key={project.id}><button type="button" className="import-photo-button" disabled={importing} onClick={() => void loadSavedProject(project.id)}>{project.nombre}</button></li>
                  ))}</ul>
                ) : !projectMessage && <p>Aún no tienes proyectos guardados.</p>}
              </div>
            )}
            {projectMessage && <p role="status">{projectMessage}</p>}
            {projectNeedsLogin && <a href="/iniciar-sesion" target="_blank" rel="noreferrer">Iniciar sesión en otra pestaña</a>}
            {projectPanel && <button type="button" className="import-photo-button" disabled={projectBusy} onClick={() => { setProjectPanel(null); setProjectMessage(""); setProjectNeedsLogin(false); }}>Cerrar</button>}
          </div>
        )}
        <div className="workspace-body">
        <aside className="library-sidebar" aria-label="Biblioteca del simulador">
          <div className="library-tabs" role="tablist" aria-label="Biblioteca">
            {(["Componentes", "Ejemplos"] as const).map(tab => <button type="button" role="tab" aria-selected={libraryTab === tab} className="library-tab" key={tab} onClick={() => setLibraryTab(tab)}>{tab}</button>)}
          </div>
          {libraryTab === "Componentes" ? <div className="component-tray" aria-label="Agregar componentes: arrastra uno al área de trabajo o haz clic para agregarlo">
            <label className="part-filter-select-label">Tipo de componente
              <select className="part-filter-select" aria-label="Filtrar componentes por tipo" value={partFilter} onChange={event => setPartFilter(partFilters.find(filter => filter === event.target.value) ?? "Todos")}>
                {partFilters.map(filter => <option key={filter} value={filter}>{filter}</option>)}
              </select>
            </label>
            <div className="palette-group" aria-label={partFilter === "Todos" ? "Todos los componentes" : partFilter}>
              {kinds.filter(kind => partFilter === "Todos" || specs[kind].group === partFilter).map(kind => <button key={kind} className="spotlight part-tile" aria-label={`Agregar ${specs[kind].name}`}
                onPointerDown={event => trayDown(event, kind)} onPointerMove={trayMove} onPointerUp={trayUp} onPointerCancel={trayCancel}
                onClick={() => { if (skipClick.current) skipClick.current = false; else addPart(kind); }}>
                <PartPicture kind={kind} /><span className="part-tile-name">{specs[kind].name}</span>
              </button>)}
            </div>
          </div> : libraryTab === "Ejemplos" ? <div className="example-list">
            {examples.map((example, index) => <article className={`example-card${selectedExample === index ? " example-card-selected" : ""}`} key={example.name}>
              <button type="button" className="example-select" aria-expanded={selectedExample === index} onPointerDown={event => examplePointerDown(event, index)} onPointerMove={examplePointerMove} onPointerUp={examplePointerUp} onPointerCancel={examplePointerCancel} onClick={() => { if (skipExampleClick.current) skipExampleClick.current = false; else setSelectedExample(selectedExample === index ? null : index); }}>
                <span className="example-preview" aria-hidden="true"><svg viewBox="0 0 220 82">
                  <g><rect x="8" y="11" width="204" height="60" rx="6" className="example-board"/><path d="M20 25h180M20 57h180" className="example-board-rail"/>{Array.from({ length: 18 }, (_, hole) => <circle key={hole} cx={24 + hole * 10} cy="40" r="1.5" className="example-board-hole"/>)}</g>
                  <path d="M28 40h35m25 0h35m25 0h42" className="example-wire"/>
                  {example.kinds.slice(0, 4).map((kind, partIndex) => <g key={`${kind}-${partIndex}`} transform={`translate(${34 + partIndex * 48} 40)`}><circle r="13" className={`example-part example-part-${kind}`}/><foreignObject x="-10" y="-10" width="20" height="20"><PartPicture kind={kind}/></foreignObject></g>)}
                </svg></span>
                <strong>{String(index + 1).padStart(2, "0")} · {example.name}</strong><span>Con protoboard</span>
              </button>
              {selectedExample === index && <div className="example-choices"><button type="button" onClick={() => loadExample(index)}>Ver completo</button><button type="button" onClick={() => loadExample(index, 0)}>Paso a paso</button></div>}
              {guidedExample === index && <div className="guided-card" aria-live="polite"><p>Paso {guidedStep + 1} de {example.kinds.length + 1}.</p><button type="button" onClick={() => {
                const nextStep = parts.filter(part => part.kind !== "breadboard").length + 1;
                if (nextStep >= example.kinds.length) { loadExample(index); return; }
                loadExample(index, nextStep);
              }}>Siguiente paso</button><button type="button" onClick={() => setGuidedExample(null)}>Salir de la guía</button></div>}
            </article>)}
          </div> : <div className="sketch-editor">
            <label>Placa
              <select value={sketchBoard} onChange={event => setSketchBoard(event.target.value === "esp32-devkit-v1" ? "esp32-devkit-v1" : "arduino-uno-r3")}>
                <option value="arduino-uno-r3">Arduino Uno R3</option><option value="esp32-devkit-v1">ESP32 DevKit V1</option>
              </select>
            </label>
            <textarea spellCheck={false} aria-label="Código Arduino" value={sketch} onChange={event => setSketch(event.target.value)} />
            <button type="button" className="run-button sketch-run" onClick={() => void runSketch()} disabled={sketchRunning}>{sketchRunning ? "Ejecutando…" : "Compilar y ejecutar"}</button>
            <pre className="sketch-output" role="status">{sketchOutput || "La compilación y la salida del sketch aparecerán aquí."}</pre>
          </div>}
          {selected && <div className="selection-tools mt-2">
              <button className="control-button" onClick={() => rotatePart(selected.id)} aria-label={`Girar ${specs[selected.kind].name} 90 grados en sentido horario`} title="Girar 90° en sentido horario">Girar 90° ↻</button>
              {controlLabel(selected) && <label>{controlLabel(selected)}
                <span className="value-input"><input type="number" min="0.01" step={selected.kind === "transistor" ? "10" : selected.kind === "capacitor" || selected.kind === "inductor" ? "10" : "0.1"} value={selected.value} onChange={event => { const value = Number(event.target.value); if (Number.isFinite(value) && value > 0) changePart(selected.id, { value }); }} aria-label={`${controlLabel(selected)} del componente`} /><span>{specs[selected.kind].unit}</span></span>
              </label>}
              {(selected.kind === "switch" || selected.kind === "push-button") && <button className="control-button" onClick={() => changePart(selected.id, { on: !selected.on })}>{selected.kind === "switch" ? (selected.on ? "Abrir switch" : "Cerrar switch") : (selected.on ? "Soltar pulsador" : "Pulsar")}</button>}
              {selected.kind === "potentiometer" && <label>Posición <input className="position-slider" type="range" min="0" max="1" step="0.01" value={selected.position ?? 0.5} onChange={event => changePart(selected.id, { position: Number(event.target.value) })} aria-label="Posición del potenciómetro" /><span>{Math.round((selected.position ?? 0.5) * 100)}%</span></label>}
              {selected.kind === "transistor" && <label>Tipo <select value={selected.polarity ?? "NPN"} onChange={event => changePart(selected.id, { polarity: event.target.value as "NPN" | "PNP" })}><option value="NPN">NPN</option><option value="PNP">PNP</option></select></label>}
            </div>}
        </aside>
        <div ref={canvasRef} tabIndex={-1} className={`canvas-wrap${ghost?.over || exampleGhost?.over ? " drop-target" : ""}`}>
          {showPhoto && photo ? <PhotoOverlay url={photo.url} sam={photo.sam} analysis={photo.analysis} /> : view === "3d" ? <Circuit3D parts={placed} wires={jumpers} mount={mount} selectedIds={selectedIds} pending={pendingTerminal} onSelect={(id, extend) => {
            selectPart(id, extend);
            canvasRef.current?.focus();
          }} onSwitchToggle={id => {
            const part = parts.find(item => item.id === id);
            if (part?.kind !== "switch") return;
            selectPart(id);
            changePart(id, { on: !part.on });
          }} onTerminal={connectTerminal} onSelectWire={(id, extend) => {
            selectWire(id, extend);
            canvasRef.current?.focus();
          }} onLocator={locate => { locate3d.current = locate; }} /> :
          <svg ref={svgRef} className="circuit-canvas" viewBox={`${canvasViewX} ${canvasViewY} ${canvasViewWidth} ${canvasViewHeight}`} style={{ aspectRatio: `${canvasWidth} / 560` }} role="group"
            aria-label="Zoom con Ctrl o Command y rueda. Clic derecho y arrastra para mover; Shift y arrastra para mover a los lados."
            onContextMenu={event => event.preventDefault()}
            onPointerDownCapture={startCanvasPinch} onPointerMoveCapture={moveCanvasPinch} onPointerUpCapture={endCanvasPinch} onPointerCancelCapture={endCanvasPinch}
            onPointerDown={startBoxSelection} onPointerMove={moveBoxSelection} onPointerUp={finishBoxSelection}
            onPointerCancel={event => { if (selectionDrag.current?.pointerId === event.pointerId) cancelBoxSelection(); }}
            onLostPointerCapture={event => { if (event.target === event.currentTarget && selectionDrag.current?.pointerId === event.pointerId) cancelBoxSelection(); }}
          >
            <defs><pattern id="dot-grid" width="24" height="24" patternUnits="userSpaceOnUse"><circle className="dot-grid-dot" cx="1.5" cy="1.5" r="1" /></pattern></defs>
            <rect width={canvasWidth} height="560" fill="url(#dot-grid)" data-selection-background="" />
            {/* Protoboards lie under everything; their holes go above the wires, the parts above both. */}
            {parts.filter(part => part.kind === "breadboard").map(renderPart)}
            {wires.map(wire => {
              const from = parts.find(part => part.id === wire.from.componentId);
              const to = parts.find(part => part.id === wire.to.componentId);
              if (!from || !to) return null;
              const [x1, y1] = terminalPoint(from, wire.from.terminalId);
              const [x2, y2] = terminalPoint(to, wire.to.terminalId);
              const mid = (x1 + x2) / 2;
              const path = wire.photoRoute
                ? importedWirePath(wire.photoRoute, x1, y1, x2, y2)
                : `M${x1} ${y1} H${mid} V${y2} H${x2}`;
              return <g key={wire.id} className={`wire-group${selectedWireIds.includes(wire.id) ? " wire-selected" : ""}`} onClick={event => selectWire(wire.id, event.shiftKey)} role="button" tabIndex={0} aria-label={`Seleccionar cable ${wire.id}`} onKeyDown={event => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                if (event.repeat) return;
                selectWire(wire.id, event.shiftKey);
              }}>
                <path className={`wire${ledLit ? " wire-live" : ""}`} style={{ "--wire-color": wire.color } as CSSProperties} d={path} />
                <path className="wire-hit" d={path} />
              </g>;
            })}
            {parts.filter(part => part.kind === "breadboard").map(part => <g key={`${part.id}-holes`} transform={`translate(${part.x} ${part.y}) rotate(${part.rotation * 90})`}>
              <BreadboardHoles onHole={id => connectTerminal({ componentId: part.id, terminalId: id })} />
            </g>)}
            {parts.filter(part => part.kind !== "breadboard").map(renderPart)}
            {!parts.length && <g className="empty-canvas" transform="translate(480 270)"><circle r="27" /><path d="M-9 0h18m-9-9v18" /><text y="58">Arrastra un componente aquí para comenzar</text></g>}
            {selectionBox && <rect className="selection-box" {...selectionBox} aria-hidden="true" />}
          </svg>}
          <div className={`canvas-message${ledLit ? " message-success" : ""}`} role="status"><span className="message-indicator" />{editorMessage ?? simulation?.message}</div>
        </div>

        <div className="work-bottom">
          <div className="work-actions">
            {parts.some(part => part.photo) && <div className="photo-detections" role="group" aria-label="Componentes detectados en la foto">
              <strong>Detecciones para revisar</strong>
              {parts.filter(part => part.photo).map(part => <label key={part.id} className="photo-detection">
                <span>{part.id}</span>
                <select value={part.kind} onFocus={() => setSelectedIds([part.id])} onChange={event => retypeDetected(part.id, event.target.value as Kind)} aria-label={`Tipo de ${part.id}`}>
                  {kinds.filter(kind => kind !== "breadboard" && (part.photo?.external || kind === part.kind || !isBoard(kind))).map(kind => <option key={kind} value={kind}>{specs[kind].name}</option>)}
                </select>
                <span className="photo-confidence">{describeDetection(part.photo!, part.kind)}</span>
              </label>)}
            </div>}
            {selected && <div className="selection-tools">
              <button className="control-button" onClick={() => rotatePart(selected.id)} aria-label={`Girar ${specs[selected.kind].name} 90 grados en sentido horario`} title="Girar 90° en sentido horario">Girar 90° ↻</button>
              {controlLabel(selected) && <label>{controlLabel(selected)}
                <span className="value-input"><input type="number" min="0.01" step={selected.kind === "transistor" ? "10" : selected.kind === "capacitor" || selected.kind === "inductor" ? "10" : "0.1"} value={selected.value} onChange={event => { const value = Number(event.target.value); if (Number.isFinite(value) && value > 0) changePart(selected.id, { value }); }} aria-label={`${controlLabel(selected)} del componente`} /><span>{specs[selected.kind].unit}</span></span>
              </label>}
              {(selected.kind === "switch" || selected.kind === "push-button") && <button className="control-button" onClick={() => changePart(selected.id, { on: !selected.on })}>{selected.kind === "switch" ? (selected.on ? "Abrir switch" : "Cerrar switch") : (selected.on ? "Soltar pulsador" : "Pulsar")}</button>}
              {selected.kind === "potentiometer" && <label>Posición <input className="position-slider" type="range" min="0" max="1" step="0.01" value={selected.position ?? 0.5} onChange={event => changePart(selected.id, { position: Number(event.target.value) })} aria-label="Posición del potenciómetro" /><span>{Math.round((selected.position ?? 0.5) * 100)}%</span></label>}
              {selected.kind === "transistor" && <label>Tipo <select value={selected.polarity ?? "NPN"} onChange={event => changePart(selected.id, { polarity: event.target.value as "NPN" | "PNP" })}><option value="NPN">NPN</option><option value="PNP">PNP</option></select></label>}
            </div>}
            {selectedFailure && <p className="failure-readout">Fallo automático: {FALLA_NOMBRE[selectedFailure]}</p>}
            {selectedResult && <div className="readout"><span className={`readout-led${ledStates.get(selected?.id ?? "") === "encendido" ? " readout-on" : ""}`} />{selectedResult.voltage.toFixed(2)} V&nbsp; · &nbsp;{(selectedResult.current * 1000).toFixed(1)} mA{typeof selectedResult.measurements?.rpm === "number" ? ` · ${selectedResult.measurements.rpm.toFixed(0)} RPM` : ""}{selectedResult.measurements?.active ? " · Activo" : ""}{selectedResult.measurements?.triggered ? ` · Eco ${Number(selectedResult.measurements.echoPulseWidthMicroseconds).toFixed(0)} µs` : ""}</div>}
          </div>
        </div>
        </div>
      </section>

      <footer className="play-footer"><span><kbd>Agregar</kbd> Arrastra una pieza al área o haz clic en ella</span>{view === "3d"
        ? <><span><kbd>Girar</kbd> Arrastra para mover la cámara</span><span><kbd>Piezas</kbd> Se mueven en modo 2D</span><span><kbd>Desplazar</kbd> Arrastra con clic derecho</span><span><kbd>Acercar</kbd> Ctrl o ⌘ con la rueda</span><span><kbd>Conectar</kbd> {mount === "loose" ? "Haz clic en dos patitas, puntas o agujeros" : "Haz clic en dos borneras o agujeros"}</span><span><kbd>Quitar cable</kbd> Haz clic en el cable</span></>
        : <><span><kbd>Acercar</kbd> Ctrl/Command + rueda o pellizca</span><span><kbd>Mover vista</kbd> Clic derecho + arrastrar; Shift + arrastrar horizontal</span><span><kbd>Conectar</kbd> Selecciona dos terminales o agujeros</span><span><kbd>Mover</kbd> Arrastra o usa las flechas</span><span><kbd>Quitar cable</kbd> Selecciona el cable</span><span><kbd>Valores</kbd> Edita el componente seleccionado</span></>}
        <span><kbd>Protoboard</kbd> Cada columna une a–e y f–j; cada riel va de punta a punta</span>
        <span className="model-note"></span></footer>
      {ghost && <div className={`drag-ghost${ghost.over ? " ghost-over" : ""}`} style={{ left: ghost.x, top: ghost.y }} aria-hidden="true"><PartPicture kind={ghost.kind} /></div>}
      {exampleGhost && <div className={`example-drag-ghost${exampleGhost.over ? " ghost-over" : ""}`} style={{ left: exampleGhost.x, top: exampleGhost.y }} aria-hidden="true">{examples[exampleGhost.index].name}</div>}
    </main>
    <Mascot courses={courses} circuit={assistantCircuit} selectedComponentId={selected?.id} onCheckCircuit={checkCircuit} onApplyCircuitDraft={applyCircuitDraft} />
    </>
  );
}
