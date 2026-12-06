import { pageKey, supportsDoodles, workspaceRequest } from "../shared/storage";
import type { Doodle, PageState, WorkspaceAction } from "../shared/types";

const toolbarButton = document.querySelector<HTMLButtonElement>("#toggle-toolbar")!;
const pageIdentity = document.querySelector<HTMLParagraphElement>("#page-identity")!;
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
let tabId: number | undefined;
let latestRefresh = 0;
let listSignature = "";
let dialogAction: { kind: "rename" | "delete"; id: string } | undefined;

function showStatus(message: string): void {
  status.textContent = message;
  status.hidden = !message;
}

async function toggleToolbar(): Promise<void> {
  if (tabId === undefined) return;
  toolbarButton.disabled = true;
  try {
    const result = await chrome.tabs.sendMessage(tabId, { type: "DOODLE_TOGGLE_TOOLBAR" }, { frameId: 0 });
    if (!result?.ok) throw new Error();
    toolbarButton.textContent = result.visible ? "Close annotation toolbar" : "Open annotation toolbar";
    showStatus("");
  } catch {
    showStatus("Could not reach Doodle on this page. Refresh the page and try again.");
  } finally { toolbarButton.disabled = false; }
}

async function perform(action: WorkspaceAction): Promise<void> {
  if (!url) return;
  try {
    await workspaceRequest(url, action);
    showStatus("");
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
  add.disabled = false;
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

toolbarButton.addEventListener("click", () => void toggleToolbar());
add.addEventListener("click", () => void perform({ kind: "create" }));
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
});

void (async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.url && supportsDoodles(tab.url)) {
    url = tab.url;
    page = pageKey(url);
    const parsed = new URL(url);
    pageIdentity.textContent = `${parsed.host}${parsed.pathname === "/" ? "" : parsed.pathname}`;
    pageIdentity.title = url;
    tabId = tab.id;
    if (tabId !== undefined) {
      toolbarButton.disabled = false;
      void chrome.tabs.sendMessage(tabId, { type: "DOODLE_TOOLBAR_STATUS" }, { frameId: 0 }).then((result) => {
        if (result?.visible && !toolbarButton.disabled) toolbarButton.textContent = "Close annotation toolbar";
      }).catch(() => {});
    }
    await refreshWorkspaces();
  } else {
    hint.textContent = "Doodles aren’t available on this page.";
  }
})().catch(() => { hint.textContent = "Could not find the current page."; });
