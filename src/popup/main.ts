import {
  DOODLE_VIEW_KEY, HIGHLIGHT_COLOR_KEY, getDoodleView, getHighlightColor, getHighlightColors
} from "../shared/settings";
import { pageKey, supportsDoodles, workspaceRequest } from "../shared/storage";
import type { Doodle, PageState, WorkspaceAction } from "../shared/types";

const controls = document.querySelector("fieldset")!;
const color = document.querySelector<HTMLSelectElement>("#highlight-color")!;
const view = document.querySelector<HTMLInputElement>("#doodle-view")!;
const clearButton = document.querySelector<HTMLButtonElement>("#clear-highlights")!;
const status = document.querySelector<HTMLDivElement>("#status")!;
const list = document.querySelector<HTMLUListElement>("#doodles")!;
const hint = document.querySelector<HTMLParagraphElement>("#workspace-hint")!;
const add = document.querySelector<HTMLButtonElement>("#add-doodle")!;
const dialog = document.querySelector<HTMLDialogElement>("#workspace-dialog")!;
const dialogTitle = document.querySelector<HTMLHeadingElement>("#dialog-title")!;
const dialogMessage = document.querySelector<HTMLParagraphElement>("#dialog-message")!;
const nameField = document.querySelector<HTMLLabelElement>("#name-field")!;
const nameInput = document.querySelector<HTMLInputElement>("#doodle-name")!;
const confirmAction = document.querySelector<HTMLButtonElement>("#confirm-action")!;

let url: string | undefined;
let page: string | undefined;
let current: PageState | undefined;
let latestRefresh = 0;
let listSignature = "";
let dialogAction: { kind: "rename" | "delete"; id: string } | undefined;

function showStatus(message: string): void {
  status.textContent = message;
  status.hidden = !message;
}

async function loadSettings(): Promise<void> {
  const [colors, selected, enabled] = await Promise.all([
    getHighlightColors(), getHighlightColor(), getDoodleView()
  ]);
  color.replaceChildren(...colors.map(({ label, value }) => new Option(label, value)));
  color.value = selected;
  view.checked = enabled;
}

async function save(key: string, value: string | boolean): Promise<void> {
  try {
    await chrome.storage.local.set({ [key]: value });
    showStatus("");
  } catch {
    showStatus("Could not save settings.");
    await loadSettings().catch(() => { controls.disabled = true; });
  }
}

async function perform(action: WorkspaceAction): Promise<void> {
  if (!url) return;
  try {
    await workspaceRequest(url, action);
    showStatus(action.kind === "clear" ? "Cleared highlights, underlines, and Marks in the active Doodle." : "");
  } catch (error) {
    showStatus(error instanceof Error ? error.message : "Could not update Doodles.");
  }
  await refreshWorkspaces();
}

function openDialog(kind: "rename" | "delete", doodle: Doodle): void {
  dialogAction = { kind, id: doodle.id };
  dialogTitle.textContent = kind === "rename" ? "Rename Doodle" : "Delete Doodle?";
  dialogMessage.hidden = kind === "rename";
  dialogMessage.textContent = kind === "delete" ? `“${doodle.name}” and its annotations will be deleted.` : "";
  nameField.hidden = kind !== "rename";
  nameInput.required = kind === "rename";
  nameInput.value = doodle.name;
  confirmAction.textContent = kind === "rename" ? "Save name" : "Delete";
  dialog.returnValue = "";
  dialog.showModal();
  if (kind === "rename") nameInput.select();
}

function renderWorkspaces(state: PageState, switched: boolean): void {
  const active = state.doodles.find(({ id }) => id === state.activeId);
  add.disabled = false;
  clearButton.disabled = !active?.annotations.length;
  hint.hidden = state.doodles.length > 0;
  hint.textContent = "Highlight something or press + to start a Doodle.";
  const signature = JSON.stringify([state.activeId, state.doodles.map(({ id, name, annotations, strokes }) => [id, name, annotations.length, strokes?.length ?? 0])]);
  if (listSignature === signature) return;
  listSignature = signature;

  const focused = document.activeElement as HTMLElement | null;
  const focusKey = focused?.dataset.focusKey;
  list.replaceChildren(...state.doodles.map((doodle) => {
    const isActive = doodle.id === state.activeId;
    const count = doodle.annotations.length + (doodle.strokes?.length ?? 0);
    const row = document.createElement("li");
    row.className = isActive ? "doodle-row active" : "doodle-row";
    if (isActive && switched) row.classList.add("just-activated");

    function button(key: string, label: string, click: () => void): HTMLButtonElement {
      const element = document.createElement("button");
      element.type = "button";
      element.textContent = label;
      element.dataset.focusKey = `${doodle.id}:${key}`;
      element.addEventListener("click", click);
      return element;
    }

    const select = button("select", "", () => void perform({ kind: "switch", id: doodle.id }));
    select.className = "doodle-select";
    select.setAttribute("aria-pressed", String(isActive));
    const name = document.createElement("span");
    name.className = "doodle-name";
    name.textContent = doodle.name;
    const meta = document.createElement("span");
    meta.className = "doodle-meta";
    meta.textContent = `${isActive ? "✓ Active · " : ""}${count} ${count === 1 ? "annotation" : "annotations"}`;
    select.append(name, meta);
    const rename = button("rename", "Rename", () => openDialog("rename", doodle));
    rename.setAttribute("aria-label", `Rename ${doodle.name}`);
    const remove = button("delete", "Delete", () => {
      if (count) openDialog("delete", doodle);
      else void perform({ kind: "delete", id: doodle.id, confirmed: false });
    });
    remove.setAttribute("aria-label", `Delete ${doodle.name}`);
    row.append(select, rename, remove);
    return row;
  }));
  if (focusKey) {
    const next = Array.from(list.querySelectorAll("button")).find(({ dataset }) => dataset.focusKey === focusKey);
    (next ?? add).focus({ preventScroll: true });
  }
}

async function refreshWorkspaces(): Promise<void> {
  if (!url) return;
  const refresh = ++latestRefresh;
  try {
    const state = await workspaceRequest(url, { kind: "read" });
    if (refresh !== latestRefresh) return;
    const switched = !!current && current.activeId !== state.activeId;
    current = state;
    renderWorkspaces(state, switched);
  } catch {
    if (refresh !== latestRefresh) return;
    hint.hidden = false;
    hint.textContent = "Could not load Doodles for this page.";
  }
}

color.addEventListener("change", () => void save(HIGHLIGHT_COLOR_KEY, color.value));
view.addEventListener("change", () => void save(DOODLE_VIEW_KEY, view.checked));
add.addEventListener("click", () => void perform({ kind: "create" }));
clearButton.addEventListener("click", () => {
  if (current?.activeId) void perform({ kind: "clear", id: current.activeId });
});
dialog.addEventListener("close", () => {
  const action = dialogAction;
  dialogAction = undefined;
  if (dialog.returnValue !== "confirm" || !action) return;
  if (action.kind === "rename") void perform({ ...action, kind: "rename", name: nameInput.value });
  else void perform({ ...action, kind: "delete", confirmed: true });
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (page && changes[page]) void refreshWorkspaces();
  if (changes[DOODLE_VIEW_KEY] || changes[HIGHLIGHT_COLOR_KEY]) void loadSettings().catch(() => {});
});

void (async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.url && supportsDoodles(tab.url)) {
    url = tab.url;
    page = pageKey(url);
    await refreshWorkspaces();
  } else {
    hint.textContent = "Doodles aren’t available on this page.";
  }
})().catch(() => { hint.textContent = "Could not find the current page."; });

void loadSettings().then(() => {
  controls.disabled = false;
}).catch(() => showStatus("Could not load settings."));
