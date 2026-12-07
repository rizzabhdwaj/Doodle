import assert from "node:assert/strict";
import test from "node:test";
import { bookmarkPosition, notePosition } from "../src/content/mark-position.ts";
import { createWorkspaceStore } from "../src/shared/storage.ts";

const url = "https://example.test/notebook";
const selector = { exact: "important text", prefix: "Some ", suffix: ".", start: 5 };
const mark = { kind: "mark", id: "note-1", selector };

test("a Mark is one colored annotation, and its note saves across workspace changes and reopen", async () => {
  const stored = new Map();
  const storage = {
    async read(key) { return structuredClone(stored.get(key)); },
    async write(key, state) { stored.set(key, structuredClone(state)); }
  };
  let color = "#F4D35E";
  let opacity = 0.4;
  const reopen = () => createWorkspaceStore(storage, async () => color, async () => ({ opacity }));
  const request = reopen();
  const created = await request(url, mark);
  const [first] = created.doodles;
  assert.equal(first.name, "Untitled");
  assert.equal(first.annotations.length, 1);
  assert.equal(first.annotations[0].note, "");
  assert.equal(first.annotations[0].doodleId, first.id);
  color = "#82C4E8";
  opacity = 0.6;
  const second = await request(url, { kind: "create" });
  const save = (revision, note) => ({ kind: "save-mark", id: mark.id, doodleId: first.id, revision, note });
  await Promise.all([request(url, save(200, "Question\n<plain text>")), request(url, save(100, "old"))]);
  const loaded = await reopen()(url, { kind: "read" });
  assert.equal(loaded.activeId, second.activeId);
  assert.deepEqual(loaded.doodles[1].annotations, []);
  const saved = loaded.doodles[0].annotations[0];
  assert.deepEqual([saved.kind, saved.color, saved.appearance.opacity], ["mark", "#F4D35E", 0.4]);
  assert.deepEqual(saved.selector, selector);
  assert.equal(saved.note, "Question\n<plain text>");
  await request(url, { kind: "switch", id: first.id });
  await request(url, { kind: "clear", id: first.id });
  const cleared = await request(url, save(300, "late, after deletion"));
  assert.deepEqual(cleared.doodles[0].annotations, []);
});

test("the note positions below its bookmark when possible and flips and clamps near edges", () => {
  const viewport = { left: 0, top: 0, width: 320, height: 240 };
  assert.deepEqual(notePosition({ left: 30, top: 30, bottom: 48 }, viewport, 200, 45), { left: 30, top: 54 });
  assert.deepEqual(notePosition({ left: 302, top: 201, bottom: 219 }, viewport, 200, 60), { left: 112, top: 135 });
  assert.deepEqual(notePosition({ left: 34, top: 54, bottom: 72 }, { left: 30, top: 50, width: 120, height: 105 }, 100, 85),
    { left: 38, top: 58 });
});

test("unhighlight removes highlights and underlines, keeps Mark notes, and ignores inactive Doodles", async () => {
  let value;
  const request = createWorkspaceStore({
    async read() { return structuredClone(value); },
    async write(_key, state) { value = structuredClone(state); }
  }, async () => "#F4D35E");
  await request(url, { kind: "highlight", selector });
  await request(url, { kind: "underline", selector });
  const created = await request(url, mark);
  const { id, annotations } = created.doodles[0];
  const ids = annotations.map((item) => item.id);
  await request(url, { kind: "save-mark", id: mark.id, doodleId: id, note: "Keep this", revision: 1 });
  await request(url, { kind: "create" });
  const remove = { kind: "unhighlight", doodleId: id, ids };
  assert.equal((await request(url, remove)).doodles[0].annotations.length, 3);
  await request(url, { kind: "switch", id });
  const remaining = (await request(url, remove)).doodles[0].annotations;
  assert.equal(remaining.length, 1);
  const [savedMark] = remaining;
  assert.equal(savedMark.kind, "mark");
  assert.equal(savedMark.note, "Keep this");
  assert.equal(savedMark.highlightHidden, true);
  const undone = await request(url, { kind: "pen-undo", id });
  assert.deepEqual(undone.doodles[0].annotations.map(({ kind }) => kind), ["highlight", "underline", "mark"]);
});

test("a note chooses available space away from the marked passage", () => {
  const viewport = { left: 0, top: 0, width: 300, height: 220 };
  const passage = [{ left: 40, top: 90, right: 260, bottom: 150 }];
  const result = notePosition({ left: 100, top: 70, bottom: 88 }, viewport, 180, 58, passage);
  assert.ok(result.top + 58 <= passage[0].top);
});
