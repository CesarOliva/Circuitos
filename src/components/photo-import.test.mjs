import assert from "node:assert/strict";
import test from "node:test";
import { retainedPhotoColumns, splitPhotoHole } from "./photo-import.ts";

test("omits the unused partial section of a photographed protoboard", () => {
  assert.equal(retainedPhotoColumns(63, 30, [0, 1]), 60);
  assert.equal(splitPhotoHole("bottom-61", 30, 60), null);
});

test("keeps the partial section if an imported wire reaches it", () => {
  const endpoint = splitPhotoHole("bottom-63", 30, 63);
  assert.equal(retainedPhotoColumns(63, 30, [0, 1, endpoint.section]), 63);
});

test("keeps complete sections and the only section of a small board", () => {
  assert.equal(retainedPhotoColumns(60, 30, [0]), 60);
  assert.equal(retainedPhotoColumns(24, 30, []), 24);
});
