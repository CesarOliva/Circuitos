import assert from "node:assert/strict";
import test from "node:test";
import { photoBreadboardColumns, photoHoleColumn } from "./photo-import.ts";
import { Breadboard } from "../../simulacion/src/components/passive/Breadboard.ts";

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
