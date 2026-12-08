import { COMPONENT_SPECS, type ComponentKind } from "@/data/componentSpecs";
import { BREADBOARD_RAILS, LONG_BREADBOARD_COLUMNS, MAX_BREADBOARD_COLUMNS, type BreadboardOptions, type BreadboardRail } from "@simulacion/index";
import type { PhotoMeta } from "./photo-import";

export type SketchBoard = "arduino-uno-r3" | "esp32-devkit-v1";
export type Kind = ComponentKind | "microchip" | SketchBoard;
export type CanvasPoint = { x: number; y: number };
export type Part = CanvasPoint & {
  id: string;
  kind: Kind;
  rotation: 0 | 1 | 2 | 3;
  value: number;
  on?: boolean;
  position?: number;
  polarity?: "NPN" | "PNP";
  vertical?: boolean;
  breadboard?: BreadboardOptions;
  photo?: PhotoMeta;
  photoColumns?: { start: number; end: number };
};
export type TerminalRef = { componentId: string; terminalId: string };
export type PhotoRoute = { from: CanvasPoint; to: CanvasPoint; via: CanvasPoint[] };
export type Wire = { id: string; from: TerminalRef; to: TerminalRef; photoRoute?: PhotoRoute; color?: string };
export type CircuitLayout = { parts: Part[]; wires: Wire[]; width?: number; height?: number };
export type SavedCircuit = { layout: CircuitLayout; sketch: string; sketchBoard: SketchBoard };
export type OpenedProject = { id: string; nombre: string; circuito: SavedCircuit };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isPoint(value: unknown): value is CanvasPoint & Record<string, unknown> {
  return isRecord(value) && isNumber(value.x) && isNumber(value.y);
}

function isSketchBoard(value: unknown): value is SketchBoard {
  return value === "arduino-uno-r3" || value === "esp32-devkit-v1";
}

function isPart(value: unknown): value is Part {
  return isPoint(value) && typeof value.id === "string" && typeof value.kind === "string"
    && (Object.hasOwn(COMPONENT_SPECS, value.kind) || value.kind === "microchip" || isSketchBoard(value.kind))
    && (value.rotation === 0 || value.rotation === 1 || value.rotation === 2 || value.rotation === 3)
    && isNumber(value.value)
    && (value.on === undefined || typeof value.on === "boolean")
    && (value.position === undefined || isNumber(value.position))
    && (value.polarity === undefined || value.polarity === "NPN" || value.polarity === "PNP")
    && (value.vertical === undefined || typeof value.vertical === "boolean")
    && (value.breadboard === undefined || (value.kind === "breadboard" && isRecord(value.breadboard)
      && isNumber(value.breadboard.columns) && Number.isSafeInteger(value.breadboard.columns)
      && value.breadboard.columns >= LONG_BREADBOARD_COLUMNS && value.breadboard.columns <= MAX_BREADBOARD_COLUMNS
      && (value.breadboard.railSplitAfter === undefined || (isNumber(value.breadboard.railSplitAfter)
        && Number.isInteger(value.breadboard.railSplitAfter) && value.breadboard.railSplitAfter > 0
        && value.breadboard.railSplitAfter < value.breadboard.columns))
      && (value.breadboard.continuousRails === undefined || (Array.isArray(value.breadboard.continuousRails)
        && value.breadboard.continuousRails.every(rail => BREADBOARD_RAILS.includes(rail as BreadboardRail))))))
    && (value.photo === undefined || (isPoint(value.photo) && typeof value.photo.board === "string"
      && (value.photo.confidence === null || isNumber(value.photo.confidence))
      && (value.photo.samType === undefined || typeof value.photo.samType === "string")
      && (value.photo.corrected === undefined || typeof value.photo.corrected === "boolean")
      && (value.photo.external === undefined || typeof value.photo.external === "boolean")))
    && (value.photoColumns === undefined || (isRecord(value.photoColumns)
      && isNumber(value.photoColumns.start) && isNumber(value.photoColumns.end)));
}

function isTerminal(value: unknown): value is TerminalRef {
  return isRecord(value) && typeof value.componentId === "string" && typeof value.terminalId === "string";
}

function isWire(value: unknown): value is Wire {
  return isRecord(value) && typeof value.id === "string" && isTerminal(value.from) && isTerminal(value.to)
    && (value.color === undefined || typeof value.color === "string")
    && (value.photoRoute === undefined || (isRecord(value.photoRoute) && isPoint(value.photoRoute.from)
      && isPoint(value.photoRoute.to) && Array.isArray(value.photoRoute.via) && value.photoRoute.via.every(isPoint)));
}

export function isCircuitLayout(value: unknown): value is CircuitLayout {
  return isRecord(value)
    && (value.width === undefined || (isNumber(value.width) && value.width > 0))
    && Array.isArray(value.parts) && value.parts.every(isPart)
    && Array.isArray(value.wires) && value.wires.every(isWire);
}

export function isSavedCircuit(value: unknown): value is SavedCircuit {
  return isRecord(value) && typeof value.sketch === "string" && isSketchBoard(value.sketchBoard)
    && isCircuitLayout(value.layout);
    && isRecord(value.layout)
    && (value.layout.width === undefined || (isNumber(value.layout.width) && value.layout.width > 0))
    && (value.layout.height === undefined || (isNumber(value.layout.height) && value.layout.height > 0))
    && Array.isArray(value.layout.parts) && value.layout.parts.every(isPart)
    && Array.isArray(value.layout.wires) && value.layout.wires.every(isWire);
}
