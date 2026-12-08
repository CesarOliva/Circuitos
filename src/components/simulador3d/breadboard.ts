import * as THREE from "three";
import { BB_H, BB_LETTERS, BB_NUMBER_Y, BB_PITCH, bbY, getBreadboardLayout, type BreadboardLayout } from "@/components/breadboard";
import type { Built, Palette } from "./model";

// The body's thickness and the holes' size, in model units.
export const BREADBOARD_HEIGHT = 10;
const HEIGHT = BREADBOARD_HEIGHT;
const HOLE = 3.2;
const HOLE_DEPTH = 1.6;
// Keep the print and hole markers apart in the depth buffer at distant camera angles.
const FACE_LAYER_GAP = 0.1;
// Printing on the top face, in texture pixels per canvas unit.
const PRINT = 5;
const INK = "#5d6066";
const RED = "#d8433f";
const BLUE = "#2c6fd1";

// The playground's protoboard: a white plastic block, its face printed like the 2D card's, one hole per terminal.
// It keeps buildModel's conventions (x and y on the board, z up, mirrored root) so the table can place it like any part;
// `scale` turns the shared canvas layout into model units.
export function buildBreadboard(palette: Palette, scale: number, layout: BreadboardLayout = getBreadboardLayout()): Built {
  const { width, columns, start, end, labelX, railLines, xAt, holes: sockets, holeById, strips, long } = layout;
  const root = new THREE.Group();
  root.scale.y = -1;
  root.rotation.x = -Math.PI / 2;
  const disposables: Array<{ dispose(): void }> = [];
  const own = <T extends { dispose(): void }>(item: T) => (disposables.push(item), item);
  const w = width * scale;
  const d = BB_H * scale;

  // The block, its corners rounded and its edges eased.
  const bevel = 0.8;
  const r = 4 - bevel;
  const [x, y, bw, bd] = [-w / 2 + bevel, -d / 2 + bevel, w - 2 * bevel, d - 2 * bevel];
  const outline = new THREE.Shape();
  outline.moveTo(x + r, y);
  outline.lineTo(x + bw - r, y);
  outline.quadraticCurveTo(x + bw, y, x + bw, y + r);
  outline.lineTo(x + bw, y + bd - r);
  outline.quadraticCurveTo(x + bw, y + bd, x + bw - r, y + bd);
  outline.lineTo(x + r, y + bd);
  outline.quadraticCurveTo(x, y + bd, x, y + bd - r);
  outline.lineTo(x, y + r);
  outline.quadraticCurveTo(x, y, x + r, y);
  const shell = own(new THREE.ExtrudeGeometry(outline, { depth: HEIGHT - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 6 }));
  shell.translate(0, 0, bevel);
  // White plastic in every theme, like the real one.
  const body = new THREE.Mesh(shell, own(new THREE.MeshStandardMaterial({ color: "#f2f1ec", roughness: 0.6 })));
  body.castShadow = true;
  body.receiveShadow = true;
  root.add(body);

  // The face: channel, rail lines, numbers and letters, drawn once onto a texture laid over the top.
  const canvas = document.createElement("canvas");
  const resolution = Math.min(PRINT, 4096 / width);
  canvas.width = Math.ceil(width * resolution);
  canvas.height = Math.ceil(BB_H * resolution);
  const context = canvas.getContext("2d")!;
  context.scale(canvas.width / width, canvas.height / BB_H);
  context.translate(width / 2, BB_H / 2);
  const channel = context.createLinearGradient(0, -4, 0, 4);
  channel.addColorStop(0, "rgb(0 0 0 / 30%)");
  channel.addColorStop(0.5, "rgb(0 0 0 / 12%)");
  channel.addColorStop(1, "rgb(255 255 255 / 0%)");
  context.fillStyle = channel;
  context.fillRect(long ? start : -width / 2, -4, long ? end - start : width, 8);
  if (long) {
    context.fillStyle = "#d6d3ca";
    for (const side of [-1, 1]) context.fillRect(-width / 2 + 2, side * 83 - 1, width - 4, 2);
  }
  context.lineWidth = 1.3;
  context.textAlign = "center";
  context.textBaseline = "middle";
  for (const line of railLines) {
    context.strokeStyle = context.fillStyle = line.sign === "+" ? RED : BLUE;
    context.beginPath();
    for (const [x1, x2] of line.segments) {
      context.moveTo(x1, line.y);
      context.lineTo(x2, line.y);
    }
    context.stroke();
    context.font = "700 9px Arial, sans-serif";
    for (const side of [-1, 1]) context.fillText(line.sign === "+" ? "+" : "−", side * labelX, line.y);
  }
  context.fillStyle = INK;
  context.font = "600 6.5px ui-monospace, Menlo, Consolas, monospace";
  for (let column = 1; column <= columns; column++) {
    if (column !== 1 && column !== columns && column % 5) continue;
    for (const side of [-1, 1]) context.fillText(String(column), xAt(column), side * BB_NUMBER_Y);
  }
  for (const letter of BB_LETTERS) for (const side of [-1, 1]) context.fillText(letter, side * labelX, bbY(letter));
  const texture = own(new THREE.CanvasTexture(canvas));
  // the root's mirror flips the plane's v axis, so the canvas goes in unflipped
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const face = own(new THREE.PlaneGeometry(w, d));
  face.translate(0, 0, HEIGHT + FACE_LAYER_GAP);
  const print = new THREE.Mesh(face, own(new THREE.MeshStandardMaterial({ map: texture, transparent: true, depthWrite: false, roughness: 0.62 })));
  print.receiveShadow = true;
  print.raycast = () => {};
  root.add(print);

  // The holes, one instance each, so a hole and its strip can light up on their own.
  const pocket = own(new THREE.BoxGeometry(HOLE, HOLE, HOLE_DEPTH));
  pocket.translate(0, 0, HEIGHT - HOLE_DEPTH / 2 + 2 * FACE_LAYER_GAP);
  const holes = new THREE.InstancedMesh(pocket, own(new THREE.MeshBasicMaterial({ color: "#ffffff" })), sockets.length);
  holes.raycast = () => {};
  // Wide invisible targets over every hole, for the pointer.
  const cell = own(new THREE.BoxGeometry(BB_PITCH * scale * 0.94, BB_PITCH * scale * 0.94, 1.2));
  cell.translate(0, 0, HEIGHT + 0.6);
  const targets = new THREE.InstancedMesh(cell, own(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })), sockets.length);
  targets.userData.instances = sockets.map(hole => hole.id);
  const place = new THREE.Matrix4();
  const base = new THREE.Color("#1b1c20");
  const ends = new Map<string, THREE.Vector3>();
  for (const hole of sockets) {
    place.makeTranslation(hole.x * scale, hole.y * scale, 0);
    holes.setMatrixAt(hole.index, place);
    targets.setMatrixAt(hole.index, place);
    holes.setColorAt(hole.index, base);
    ends.set(hole.id, new THREE.Vector3(hole.x * scale, hole.y * scale, HEIGHT));
  }
  root.add(holes, targets);

  const accent = new THREE.Color(palette.accent);
  const bright = accent.clone().lerp(new THREE.Color("#ffffff"), 0.35);
  const colour = new THREE.Color();
  shell.computeBoundingBox();

  return {
    root,
    terminals: new Map(),
    ends,
    exit: new THREE.Vector3(0, 0, 9),
    extent: shell.boundingBox!.clone(),
    // The marked holes in the accent, and every hole joined to them a little less.
    tint(marks) {
      for (const hole of sockets) holes.setColorAt(hole.index, base);
      for (const [id, strength] of marks) {
        const hole = holeById.get(id);
        if (!hole) continue;
        for (const mate of strips[hole.strip]) holes.setColorAt(holeById.get(mate)!.index, colour.copy(base).lerp(accent, strength));
      }
      for (const [id] of marks) {
        const hole = holeById.get(id);
        if (hole) holes.setColorAt(hole.index, bright);
      }
      holes.instanceColor!.needsUpdate = true;
    },
    dispose() {
      holes.dispose();
      targets.dispose();
      for (const item of disposables) item.dispose();
    },
  };
}
