import assert from "node:assert/strict";
import test from "node:test";
import { createWorkspaceStore } from "../src/shared/storage.ts";
import { eraserHits, penPath } from "../src/content/pen-geometry.ts";

const url = "https://example.test/sketchbook";
const read = { kind: "read" };
const active = (state) => state.doodles.find(({ id }) => id === state.activeId);
const stroke = (id) => ({ id, points: [{ x: 50, y: 1300 }, { x: 80, y: 1350 }], color: "#B5A0E8",
  strokeWidth: 2.5, opacity: 0.9, seed: 123, roughness: 0.5, bowing: 0.3, disableMultiStroke: true, smoothing: true });

function fixture() {
  const values = new Map();
  const storage = {
    async read(key) { return structuredClone(values.get(key)); },
    async write(key, state) { values.set(key, structuredClone(state)); }
  };
  const reopen = () => createWorkspaceStore(storage, async () => "#F4D35E");
  return { request: reopen(), reopen };
}

test("first stroke creates a Doodle and persists document coordinates and styling", async () => {
  const { request, reopen } = fixture();
  assert.equal((await request(url, read)).activeId, null);
  const original = stroke("ink");
  const made = active(await request(url, { kind: "pen-draw", id: null, stroke: original }));
  const restored = active(await reopen()(url, read));
  assert.equal(restored.name, "Untitled");
  assert.equal(restored.id, made.id);
  const { doodleId, createdAt, ...saved } = restored.strokes[0];
  assert.equal(doodleId, made.id);
  assert.ok(createdAt > 0);
  assert.deepEqual(saved, original);
  await assert.rejects(request(url, { kind: "delete", id: made.id, confirmed: false }), /Confirm/);
});

test("one eraser drag is reversible across restarts and redo is cleared by a new action", async () => {
  const { request, reopen } = fixture();
  const made = active(await request(url, { kind: "pen-draw", id: null, stroke: stroke("a") }));
  const id = made.id;
  await request(url, { kind: "pen-draw", id, stroke: stroke("b") });
  const erased = active(await request(url, { kind: "pen-erase", id, strokeIds: ["a", "b"] }));
  assert.deepEqual(erased.strokes, []);
  const restored = active(await reopen()(url, { kind: "pen-undo", id }));
  assert.deepEqual(restored.strokes.map(({ id }) => id), ["a", "b"]);
  assert.deepEqual(active(await request(url, { kind: "pen-redo", id })).strokes, []);
  await request(url, { kind: "pen-undo", id });
  const afterEdit = active(await request(url, { kind: "pen-draw", id, stroke: stroke("c") }));
  assert.deepEqual(afterEdit.penHistory.redo, []);
});

test("margin ink keeps its shared anchor, negative offsets, and fallback through restart and undo", async () => {
  const { request, reopen } = fixture();
  const anchor = { selector: "main > p:nth-of-type(1)", tag: "p", fingerprint: "50:abc", width: 510, height: 52 };
  const a = { ...stroke("a"), anchored: { anchor, points: [{ x: -30, y: 6 }, { x: -12, y: 24 }] } };
  const b = { ...stroke("b"), anchored: { anchor, points: [{ x: -11, y: 8 }, { x: -4, y: 24 }] } };
  const id = (await request(url, { kind: "pen-draw", id: null, stroke: a })).activeId;
  await request(url, { kind: "pen-draw", id, stroke: b });
  await request(url, { kind: "pen-erase", id, strokeIds: ["a"] });
  const restored = active(await reopen()(url, { kind: "pen-undo", id }));
  assert.deepEqual(restored.strokes.map(({ anchored, points, seed }) => ({ anchored, points, seed })),
    [a, b].map(({ anchored, points, seed }) => ({ anchored, points, seed })));
});

test("workspace switches reject stale pen commits without affecting highlights or other history", async () => {
  const { request } = fixture();
  const first = active(await request(url, { kind: "pen-draw", id: null, stroke: stroke("first") }));
  await request(url, { kind: "highlight", selector: { exact: "text", prefix: "", suffix: "" } });
  const next = active(await request(url, { kind: "create" }));
  await assert.rejects(request(url, { kind: "pen-draw", id: first.id, stroke: stroke("late") }), /active Doodle changed/);
  await request(url, { kind: "pen-draw", id: next.id, stroke: stroke("second") });
  await request(url, { kind: "pen-undo", id: next.id });
  const reopened = active(await request(url, { kind: "switch", id: first.id }));
  assert.deepEqual(reopened.strokes.map(({ id }) => id), ["first"]);
  assert.deepEqual(reopened.penHistory.undo.map(({ kind }) => kind), ["draw", "text"]);
  const cleared = active(await request(url, { kind: "clear", id: first.id }));
  assert.equal(cleared.annotations.length, 0);
  assert.equal(cleared.strokes.length, 1);
});

test("eraser catches a fast cursor crossing between samples without erasing distant ink", () => {
  const ink = [{ x: 100, y: 1000 }, { x: 100, y: 1100 }];
  assert.ok(eraserHits(ink, { x: 50, y: 1050 }, { x: 150, y: 1050 }, 7));
  assert.equal(eraserHits(ink, { x: 50, y: 900 }, { x: 150, y: 900 }, 7), false);
  assert.ok(eraserHits([ink[0]], { x: 106, y: 1000 }, { x: 106, y: 1000 }, 7));
});

test("pen curves damp small sideways jitter while keeping endpoints and sharp corners", () => {
  const first = { x: 0, y: 0 };
  const last = { x: 10, y: 0 };
  const noisy = [first, { x: 5, y: .6 }, last];
  const curve = penPath(noisy, true);
  assert.match(curve, /^M0 0.*Q5 (0\.\d+) .*L10 0$/);
  assert.ok(Number(curve.match(/Q5 ([\d.]+)/)[1]) < .6);
  assert.deepEqual(noisy[1], { x: 5, y: .6 });
  assert.equal(penPath(noisy, false), "M0 0L5 0.6L10 0");

  const smallLetter = [first, { x: .6, y: 0 }, { x: .6, y: 1 }, { x: 0, y: 1 }];
  assert.equal(penPath(smallLetter, true), penPath(smallLetter, false));
  assert.equal(penPath([first], true), "M0 0L0 0");
});
