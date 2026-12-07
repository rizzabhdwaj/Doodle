import { getHighlightAppearance, getHighlightColor } from "../shared/settings";
import { createWorkspaceStore } from "../shared/storage";
import type { WorkspaceAction, WorkspaceResponse } from "../shared/types";

const MENU_ID = "doodle";
const HIGHLIGHT_MENU_ID = "doodle-highlight";
const UNHIGHLIGHT_MENU_ID = "doodle-unhighlight";
const UNDERLINE_MENU_ID = "doodle-underline";
const PEN_MENU_ID = "doodle-pen";
const MARK_MENU_ID = "doodle-mark";
const TOOLBAR_MENU_ID = "doodle-toolbar";

// Firefox can update an open native menu. Chromium only supports selection contexts.
const menus = chrome.contextMenus as typeof chrome.contextMenus & {
  onShown?: { addListener(listener: (info: { frameId?: number; contexts: string[] }, tab: chrome.tabs.Tab) => void): void };
  onHidden?: { addListener(listener: () => void): void };
  refresh?: () => void;
};

function createContextMenus(): void {
  // Remove old entries first. This makes reloading the unpacked extension safe
  // and prevents duplicate-id errors after changing the menu code.
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ID,
      title: "Doodle",
      contexts: ["all"],
      documentUrlPatterns: ["http://*/*", "https://*/*", "file:///*"]
    });

    chrome.contextMenus.create({
      id: TOOLBAR_MENU_ID,
      parentId: MENU_ID,
      title: "Toggle annotation toolbar",
      contexts: ["all"]
    });

    chrome.contextMenus.create({
      id: HIGHLIGHT_MENU_ID,
      parentId: MENU_ID,
      title: "Highlight",
      contexts: ["selection"]
    });

    chrome.contextMenus.create({
      id: UNHIGHLIGHT_MENU_ID,
      parentId: MENU_ID,
      title: "Unhighlight",
      contexts: ["selection"],
      visible: !menus.onShown
    });

    chrome.contextMenus.create({
      id: UNDERLINE_MENU_ID,
      parentId: MENU_ID,
      title: "Underline",
      contexts: ["selection"]
    });

    chrome.contextMenus.create({
      id: PEN_MENU_ID,
      parentId: MENU_ID,
      title: "Pen",
      contexts: ["all"]
    });

    chrome.contextMenus.create({
      id: MARK_MENU_ID,
      parentId: MENU_ID,
      title: "Mark",
      contexts: ["selection"]
    });
  });
}

// Install/startup covers normal browser usage. Calling it immediately also
// makes the menu appear when a temporary extension is reloaded in Firefox.
chrome.runtime.onInstalled.addListener(createContextMenus);
chrome.runtime.onStartup.addListener(createContextMenus);
createContextMenus();

let menuVersion = 0;
menus.onShown?.addListener((info, tab) => {
  const version = ++menuVersion;
  if (tab?.id === undefined || info.frameId || !info.contexts.includes("selection")) return;
  void chrome.tabs.sendMessage(tab.id, { type: "DOODLE_CAN_UNHIGHLIGHT" }, { frameId: 0 }).then((visible) => {
    if (version !== menuVersion) return;
    menus.update(UNHIGHLIGHT_MENU_ID, { visible: visible === true }, () => {
      if (version === menuVersion && !chrome.runtime.lastError) menus.refresh?.();
    });
  }).catch(() => {});
});
menus.onHidden?.addListener(() => {
  ++menuVersion;
  menus.update(UNHIGHLIGHT_MENU_ID, { visible: false }, () => { void chrome.runtime.lastError; });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (tab?.id === undefined) return;
  const type = info.menuItemId === HIGHLIGHT_MENU_ID ? "DOODLE_HIGHLIGHT_SELECTION" :
    info.menuItemId === UNHIGHLIGHT_MENU_ID ? "DOODLE_UNHIGHLIGHT_SELECTION" :
    info.menuItemId === UNDERLINE_MENU_ID ? "DOODLE_UNDERLINE_SELECTION" :
    info.menuItemId === MARK_MENU_ID ? "DOODLE_MARK_SELECTION" :
    info.menuItemId === PEN_MENU_ID ? "DOODLE_TOGGLE_PEN" :
    info.menuItemId === TOOLBAR_MENU_ID ? "DOODLE_TOGGLE_TOOLBAR" : undefined;
  if (!type) return;

  // The content script owns the current selection and pen mode.
  void chrome.tabs.sendMessage(tab.id, { type }, { frameId: 0 }).catch(() => {
    // Browser-internal pages or tabs loaded before the extension may not have a listener.
  });
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== "toggle-toolbar") return;
  void (async () => {
    const tabId = tab?.id ?? (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id;
    if (tabId !== undefined) await chrome.tabs.sendMessage(tabId, { type: "DOODLE_TOOLBAR_COMMAND" }, { frameId: 0 });
  })().catch(() => {});
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "DOODLE_CHECK_DEFAULT_TOOLBAR_SHORTCUT" || sender.frameId !== 0) return;
  void chrome.commands.getAll().then((commands) => {
    const shortcut = commands.find(({ name }) => name === "toggle-toolbar")?.shortcut;
    sendResponse(shortcut?.toLowerCase().split("+").sort().join("+") === "alt+d+shift");
  }, () => sendResponse(false));
  return true;
});

const workspace = createWorkspaceStore({
  async read(key) { return (await chrome.storage.local.get(key))[key]; },
  async write(key, state) { await chrome.storage.local.set({ [key]: state }); }
}, getHighlightColor, getHighlightAppearance);

chrome.runtime.onMessage.addListener((message: { type: string; url: string; action: WorkspaceAction }, _sender,
  sendResponse: (response: WorkspaceResponse) => void) => {
  if (message?.type !== "DOODLE_WORKSPACE") return;
  void Promise.resolve().then(() => workspace(message.url, message.action)).then(
    (state) => sendResponse({ state }),
    (error) => sendResponse({ error: error instanceof Error ? error.message : "Could not update Doodles." })
  );
  return true;
});
