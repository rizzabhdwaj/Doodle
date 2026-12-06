import assert from "node:assert/strict";
import test from "node:test";
import { createWorkspaceStore, pageKey } from "../src/shared/storage.ts";

const url = "https://example.test/notes?p=1#intro";
const selector = (exact) => ({ exact, prefix: "", suffix: "" });
const highlight = (exact) => ({ kind: "highlight", selector: selector(exact) });
const read = { kind: "read" };
const create = { kind: "create" };
const switchTo = (id) => ({ kind: "switch", id });
const deleteDoodle = (id, confirmed) => ({ kind: "delete", id, confirmed });
const active = (state) => state.doodles.find(({ id }) => id === state.activeId);
const text = (doodle) => doodle.annotations.map(({ selector }) => selector.exact);

function memoryStore(initial) {
  const pages = new Map(initial);
  return {
    pages,
    async read(key) { return structuredClone(pages.get(key)); },
    async write(key, state) { pages.set(key, structuredClone(state)); }
  };
}

const color = async () => "#F4D35E";

test("toolbar actions share one history and stale selections cannot modify another Doodle", async () => {
  const workspace = createWorkspaceStore(memoryStore(), color);
  const first = active(await workspace(url, { ...highlight("passage"), expectedId: null, color: "#82C4E8" }));
  const annotation = first.annotations[0];
  assert.equal(annotation.color, "#82C4E8");
  const ink = { id: "ink", points: [{ x: 15, y: 25 }], color: annotation.color, seed: 2,
    strokeWidth: 2.5, opacity: .9, roughness: .5, bowing: .3, smoothing: true, disableMultiStroke: true };
  await workspace(url, { kind: "pen-draw", id: first.id, stroke: ink });
  const afterErase = active(await workspace(url, { kind: "pen-erase", id: first.id, strokeIds: [ink.id], annotationIds: [annotation.id] }));
  assert.deepEqual(afterErase.annotations, []);
  assert.deepEqual(afterErase.strokes, []);
  const restored = active(await workspace(url, { kind: "pen-undo", id: first.id }));
  assert.deepEqual(restored.annotations.map(({ id }) => id), [annotation.id]);
  assert.deepEqual(restored.strokes.map(({ id }) => id), [ink.id]);
  assert.deepEqual(active(await workspace(url, { kind: "pen-redo", id: first.id })).strokes, []);

  const second = active(await workspace(url, create));
  await assert.rejects(workspace(url, { ...highlight("stale"), expectedId: first.id }), /active Doodle changed/);
  await assert.rejects(workspace(url, { kind: "pen-undo", id: first.id }), /active Doodle changed/);
  const stillEmpty = active(await workspace(url, read));
  assert.equal(stillEmpty.id, second.id);
  assert.deepEqual(stillEmpty.annotations, []);
  const back = active(await workspace(url, switchTo(first.id)));
  assert.deepEqual(back.annotations, []);
  assert.deepEqual(back.strokes, []);
});

test("first highlight creates a workspace; subsequent layers stay isolated and persist", async () => {
  const storage = memoryStore();
  const workspace = createWorkspaceStore(storage, color);
  assert.deepEqual(await workspace(url, read), { version: 2, activeId: null, doodles: [] });
  assert.equal(storage.pages.size, 0);
  const first = active(await workspace(url, highlight("one")));
  const second = active(await workspace(url, create));
  const third = active(await workspace(url, create));
  assert.deepEqual([first.name, second.name, third.name], ["Untitled", "Untitled-2", "Untitled-3"]);
  assert.deepEqual([second.annotations, third.annotations], [[], []]);
  await workspace(url, switchTo(second.id));
  await workspace(url, highlight("two"));
  await workspace(url, { kind: "rename", id: second.id, name: "  Questions  " });

  // Create a fresh background store to model restarting with the same storage.
  const reopened = createWorkspaceStore(storage, color);
  const state = await reopened("https://example.test/notes?p=1#bottom", read);
  assert.equal(state.activeId, second.id);
  assert.equal(active(state).name, "Questions");
  assert.equal(active(state).page, pageKey(url));
  assert.deepEqual(text(active(state)), ["two"]);
  assert.deepEqual(text(active(await reopened(url, switchTo(first.id)))), ["one"]);
  assert.equal((await reopened("https://example.test/notes?p=2", read)).doodles.length, 0);
});

test("a switch waits behind an in-progress highlight and parallel writes are preserved", async () => {
  let release;
  let started;
  const writing = new Promise((resolve) => { started = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  const workspace = createWorkspaceStore(memoryStore(), async () => {
    started();
    await gate;
    return color();
  });
  const otherTab = "https://example.test/notes?p=1#result";
  const first = active(await workspace(url, create));
  const second = active(await workspace(otherTab, create));
  await workspace(url, switchTo(first.id));
  const pending = workspace(url, highlight("first layer"));
  await writing;
  const switching = workspace(otherTab, switchTo(second.id));
  const additions = [workspace(otherTab, highlight("second layer")), workspace(url, highlight("also second"))];
  release();
  await Promise.all([pending, switching, ...additions]);
  const state = await workspace(otherTab, read);
  assert.equal(state.activeId, second.id);
  assert.deepEqual(state.doodles.map(text), [["first layer"], ["second layer", "also second"]]);
});

test("clear and delete affect only their target, and deleting the last layer leaves no workspace", async () => {
  const workspace = createWorkspaceStore(memoryStore(), color);
  const first = active(await workspace(url, highlight("keep")));
  const second = active(await workspace(url, create));
  await workspace(url, highlight("clear"));
  await assert.rejects(workspace(url, { kind: "clear", id: first.id }), /active Doodle changed/);
  await assert.rejects(workspace(url, deleteDoodle(second.id, false)), /Confirm/);
  await workspace(url, { kind: "clear", id: second.id });
  const remaining = await workspace(url, deleteDoodle(second.id, false));
  assert.equal(remaining.activeId, first.id);
  assert.deepEqual(text(active(remaining)), ["keep"]);
  const empty = await workspace(url, deleteDoodle(first.id, true));
  assert.deepEqual(empty, { version: 2, activeId: null, doodles: [] });
  assert.deepEqual(await workspace(url, read), empty);
  assert.equal(active(await workspace(url, highlight("new"))).name, "Untitled");
});

test("legacy annotations migrate once without changing IDs, colors, or anchors", async () => {
  const legacy = {
    id: "original", kind: "highlight", color: "#E98BA8",
    selector: { ...selector("old text"), occurrence: 2, start: 41 }, createdAt: 100
  };
  const storage = memoryStore([[pageKey(url), { annotations: [legacy] }]]);
  const workspace = createWorkspaceStore(storage, color);
  const [first, simultaneous] = await Promise.all([workspace(url, read), workspace(url, read)]);
  assert.equal(first.doodles.length, 1);
  assert.equal(active(first).name, "Untitled");
  assert.equal(active(first).createdAt, 100);
  assert.deepEqual(active(first).annotations, [legacy]);
  assert.deepEqual(simultaneous, first);
  assert.deepEqual(await createWorkspaceStore(storage, color)(url, read), first);
  await workspace(url, deleteDoodle(first.activeId, true));
  assert.equal((await createWorkspaceStore(storage, color)(url, read)).doodles.length, 0);
});

test("underlines preserve their type, color, and selection in the active workspace", async () => {
  const storage = memoryStore();
  const workspace = createWorkspaceStore(storage, color);
  const quote = { exact: "two words", prefix: "one ", suffix: " three", start: 4 };
  const first = active(await workspace(url, { kind: "underline", selector: quote }));
  assert.equal(first.name, "Untitled");
  await workspace(url, highlight("another quote"));
  const second = active(await workspace(url, create));
  assert.deepEqual(second.annotations, []);

  const reopened = createWorkspaceStore(storage, color);
  const switched = active(await reopened(url, switchTo(first.id)));
  assert.deepEqual(switched.annotations.map(({ kind }) => kind), ["underline", "highlight"]);
  assert.deepEqual(switched.annotations[0].selector, quote);
  assert.equal(switched.annotations[0].color, await color());
  assert.deepEqual(active(await reopened(url, { kind: "clear", id: first.id })).annotations, []);
});
