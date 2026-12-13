import test from "node:test";
import assert from "node:assert/strict";
import { pageNumber, cleanPosition, orderedPanels, initialPosition } from "../lib/position.mjs";

test("pageNumber accepts only valid whole pages", () => {
  assert.equal(pageNumber("1", 10), 1);
  assert.equal(pageNumber("10", 10), 10);
  assert.equal(pageNumber("0", 10), null);
  assert.equal(pageNumber("-1", 10), null);
  assert.equal(pageNumber("11", 10), null);
  assert.equal(pageNumber("2.5", 10), null);
  assert.equal(pageNumber("abc", 10), null);
});

test("cleanPosition rejects malformed reader state", () => {
  assert.deepEqual(cleanPosition({ n: 3, mode: "panel", panel: 2, block: 0, offset: 0.234567, dir: "rtl" }, 9), {
    n: 3,
    mode: "panel",
    panel: 2,
    block: 0,
    offset: 0.23457,
    dir: "rtl"
  });
  assert.equal(cleanPosition({ n: 0, mode: "text", panel: 0, block: 0, offset: 0, dir: "ltr" }, 9), null);
  assert.equal(cleanPosition({ n: 3, mode: "fake", panel: 0, block: 0, offset: 0, dir: "ltr" }, 9), null);
  assert.equal(cleanPosition({ n: 3, mode: "text", panel: 0, block: 0, offset: 1.1, dir: "ltr" }, 9), null);
});

test("orderedPanels follows LTR and RTL ordering within rows", () => {
  const panels = [
    { id: 1, row: 0, box: [500, 10, 900, 300] },
    { id: 2, row: 0, box: [10, 10, 490, 300] },
    { id: 3, row: 1, box: [10, 330, 900, 800] }
  ];
  assert.deepEqual(orderedPanels(panels, "ltr").map(p => p.id), [2, 1, 3]);
  assert.deepEqual(orderedPanels(panels, "rtl").map(p => p.id), [1, 2, 3]);
});

test("initialPosition is stable", () => {
  assert.deepEqual(initialPosition("page"), { n: 1, mode: "page", panel: 0, block: 0, offset: 0, dir: "ltr" });
});