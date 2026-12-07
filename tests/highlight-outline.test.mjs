import assert from "node:assert/strict";
import test from "node:test";
import { highlightShapes } from "../src/content/highlight-outline.ts";

const rect = (left, top, right, bottom) => ({ left, top, right, bottom });

test("a wrapped selection has one perimeter and retains its partial first and last lines", () => {
  const [shape, ...extra] = highlightShapes([
    rect(30, 0, 90, 15), rect(0, 18, 90, 33), rect(0, 36, 45, 51)
  ], 0, 0);
  assert.equal(extra.length, 0);
  assert.equal(shape.path, "M30 0 L90 0 L90 33 L45 33 L45 51 L0 51 L0 18 L30 18 Z");
});

test("column gutters, paragraph gaps, and non-overlapping line fragments stay separate", () => {
  const isolated = rect(0, 65, 50, 80);
  const nextLine = rect(60, 83, 75, 98);
  const shapes = highlightShapes([
    rect(0, 0, 50, 15), rect(52, 0, 95, 15), rect(0, 18, 50, 33), rect(52, 18, 95, 33), isolated, nextLine
  ], 3, 1);
  assert.equal(shapes.length, 4);
  assert.ok(shapes[0].path && shapes[1].path);
  assert.deepEqual(shapes.slice(2), [isolated, nextLine]);
});

test("overlapping line boxes have no internal edges and can reuse their path after translation", () => {
  const lines = [rect(0, 0, 100, 22), rect(0, 17, 100, 39)];
  const [shape] = highlightShapes(lines, 3, .5);
  assert.equal(shape.path, "M-3 -0.5 L103 -0.5 L103 39.5 L-3 39.5 Z");
  const [moved] = highlightShapes(lines.map(({ left, top, right, bottom }) =>
    rect(left + 74.25, top - 14.3, right + 74.25, bottom - 14.3)), 3, .5);
  assert.equal(moved.path, shape.path);
});
