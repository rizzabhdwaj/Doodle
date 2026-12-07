import "@fontsource/patrick-hand/latin-400.css";
import { pageKey, supportsDoodles, workspaceRequest } from "../shared/storage";
import type { Doodle, PageState, WorkspaceAction } from "../shared/types";
import { themeKey, watchTheme } from "../shared/theme";
import { frame, icon, rule, unframe } from "./decorations";

const toolbarButton = document.querySelector<HTMLButtonElement>("#toggle-toolbar")!;
const toolbarLabel = toolbarButton.querySelector("span")!;
const pageIdentity = document.querySelector<HTMLParagraphElement>("#page-identity")!;
const siteIcon = document.querySelector<HTMLImageElement>("#site-icon")!;
const siteFallback = document.querySelector<HTMLSpanElement>("#site-fallback")!;
const themeButton = document.querySelector<HTMLButtonElement>("#toggle-theme")!;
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
const confirmLabel = confirmAction.querySelector("span")!;

let url: string | undefined;
let page: string | undefined;
let tabId: number | undefined;
let latestRefresh = 0;
let listSignature = "";
let dialogAction: { kind: "rename" | "delete"; id: string } | undefined;

document.querySelector("main")!.before(rule(211));
document.querySelector("footer")!.before(rule(212));
add.prepend(icon("plus"));
toolbarButton.prepend(icon("toolbar"));
siteFallback.append(icon("globe"));
for (const control of document.querySelectorAll(".sketch-button, dialog, #toggle-theme")) frame(control);
const sun = icon("sun");
const moon = icon("moon");
themeButton.prepend(sun, moon);
const theme = watchTheme(document.documentElement, (value) => {
  const dark = value === "dark";
  themeButton.setAttribute("aria-pressed", String(dark));
  themeButton.title = dark ? "Switch to light theme" : "Switch to dark theme";
  sun.style.display = dark ? "" : "none";
  moon.style.display = dark ? "none" : "";
});
themeButton.addEventListener("click", async () => {
  themeButton.disabled = true;
  try {
    await chrome.storage.local.set({ [themeKey]: theme.current === "dark" ? "light" : "dark" });
  } catch {
    showStatus("Could not save the theme preference.");
  } finally {
    themeButton.disabled = false;
  }
});
siteIcon.addEventListener("load", () => { siteIcon.hidden = false; siteFallback.hidden = true; });
siteIcon.addEventListener("error", () => { siteIcon.hidden = true; siteFallback.hidden = false; });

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
    toolbarLabel.textContent = result.visible ? "Close annotation toolbar" : "Open annotation toolbar";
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
  confirmLabel.textContent = kind === "rename" ? "Save name" : "Delete";
  dialog.returnValue = "";
  dialog.showModal();
  if (kind === "rename") nameInput.select();
}

function renderWorkspaces(state: PageState): void {
  add.disabled = false;
  hint.hidden = state.doodles.length > 0;
  hint.textContent = "No Doodles on this page yet. Create one or highlight something to get started.";
  const signature = JSON.stringify([state.activeId, state.doodles.map(({ id, name, annotations, strokes }) => [id, name, annotations.length, strokes?.length ?? 0])]);
  if (listSignature === signature) return;
  listSignature = signature;

  const focused = document.activeElement as HTMLElement | null;
  const focusKey = focused?.dataset.focusKey;
  for (const row of list.querySelectorAll(".active")) unframe(row);
  list.replaceChildren(...state.doodles.map((doodle) => {
    const isActive = doodle.id === state.activeId;
    const count = doodle.annotations.length + (doodle.strokes?.length ?? 0);
    const row = document.createElement("li");
    row.className = isActive ? "doodle-row active" : "doodle-row";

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
    const rename = button("rename", "", () => openDialog("rename", doodle));
    const remove = button("delete", "", () => {
      if (count) openDialog("delete", doodle);
      else void perform({ kind: "delete", id: doodle.id, confirmed: false });
    });
    for (const [control, key, label] of [[rename, "rename", "Rename"], [remove, "delete", "Delete"]] as const) {
      control.className = "icon-button";
      control.title = `${label} ${doodle.name}`;
      control.setAttribute("aria-label", control.title);
      control.append(icon(key));
    }
    row.append(select, rename, remove);
    if (isActive) frame(row);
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
    renderWorkspaces(state);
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
    pageIdentity.textContent = parsed.hostname;
    pageIdentity.title = url;
    if (tab.favIconUrl) siteIcon.src = tab.favIconUrl;
    tabId = tab.id;
    if (tabId !== undefined) {
      toolbarButton.disabled = false;
      void chrome.commands.getAll().then((commands) => {
        const shortcut = commands.find(({ name }) => name === "toggle-toolbar")?.shortcut;
        const label = document.querySelector<HTMLElement>("#toolbar-shortcut")!;
        label.textContent = shortcut || "No shortcut assigned. Set one in your browser’s extension shortcuts.";
        label.hidden = false;
        toolbarButton.setAttribute("aria-describedby", label.id);
      }).catch(() => {});
      void chrome.tabs.sendMessage(tabId, { type: "DOODLE_TOOLBAR_STATUS" }, { frameId: 0 }).then((result) => {
        if (result?.visible && !toolbarButton.disabled) toolbarLabel.textContent = "Close annotation toolbar";
      }).catch(() => {});
    }
    await refreshWorkspaces();
  } else {
    hint.textContent = "Doodles aren’t available on this page.";
  }
})().catch(() => { hint.textContent = "Could not find the current page."; });
