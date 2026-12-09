import assert from "node:assert/strict";
import test from "node:test";
import { photoBreadboardColumns, photoHoleColumn, projectSamComponents, samResultOnPhoto } from "./photo-import.ts";
import { Breadboard } from "../../simulacion/src/components/passive/Breadboard.ts";

test("maps SAM's rectified center and mask back to each original photo", () => {
  const sam = {
    image: { width: 440, height: 270 },
    components: [{ id: 1, type: "led", confidence: 0.9, bbox: [110, 60, 15, 10], mask_polygon: [[110, 60], [125, 60], [125, 70]] }],
  };
  const results = [200, 50].map(offset => {
    const analysis = {
      breadboard: true, image: { width: 1100 - offset, height: 600 }, components: [],
      homography: [[1, -0.5, 10 - offset], [0, 1, -100], [0, 0, 1]],
      rectified: { width: 799, height: 459 },
    };
    const input = { png: "", width: 880, height: 540, toPhoto: [[1, 0.5, offset - 30], [0, 1, 60], [0, 0, 1]] };
    const remapped = samResultOnPhoto(sam, input, analysis.image);
    assert.deepEqual(remapped.image, analysis.image);
    assert.deepEqual(remapped.components[0].bbox, [250 + offset, 180, 40, 20]);
    assert.deepEqual(remapped.components[0].mask_polygon[0], [250 + offset, 180]);
    return projectSamComponents(remapped, analysis);
  });
  assert.deepEqual(results[0], results[1]);
  assert.equal(results[0][0].kind, "led");
  assert.equal(results[0][0].x, 185 / 799 - 0.5);
});

test("uses a single long board for a wide photograph with unused end columns", () => {
  assert.equal(photoBreadboardColumns(63, [1, 30, 31, 60]), 60);
  assert.equal(photoBreadboardColumns(48, [48]), 60);
  assert.equal(photoBreadboardColumns(24, []), 30);
});

test("keeps an imported endpoint beyond column 60 on the same board", () => {
  const endpoint = "bottom-63";
  const columns = photoBreadboardColumns(63, [photoHoleColumn(endpoint)]);
  assert.equal(columns, 63);
  assert.equal(photoHoleColumn("invalid-63"), 0);
  const board = new Breadboard("PB1", { columns, railSplitAfter: 31 });
  assert.ok(board.terminals.some(terminal => terminal.id === endpoint));
  assert.ok(board.terminals.some(terminal => terminal.id === "j60"));
  const rail = board.getConnectedTerminalGroups().find(group => group.includes(endpoint));
  assert.equal(rail[0], "bottom-32");
});

test("long boards split each rail at column 30 unless the photo detects continuity", () => {
  const strips = new Breadboard("PB1", { columns: 60, continuousRails: ["top+"] }).getConnectedTerminalGroups();
  const strip = id => strips.find(group => group.includes(id));
  assert.deepEqual(strip("a60"), ["a60", "b60", "c60", "d60", "e60"]);
  assert.deepEqual(strip("j60"), ["f60", "g60", "h60", "i60", "j60"]);
  assert.equal(strip("top+30"), strip("top+31"));
  assert.notEqual(strip("bottom-30"), strip("bottom-31"));
  assert.equal(strip("bottom-31"), strip("bottom-60"));
});
