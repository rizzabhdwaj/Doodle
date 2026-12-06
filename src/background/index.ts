import { getHighlightAppearance, getHighlightColor } from "../shared/settings";
import { createWorkspaceStore } from "../shared/storage";
import type { WorkspaceAction, WorkspaceResponse } from "../shared/types";

const MENU_ID = "doodle";
const HIGHLIGHT_MENU_ID = "doodle-highlight";
const UNDERLINE_MENU_ID = "doodle-underline";
const PEN_MENU_ID = "doodle-pen";
const MARK_MENU_ID = "doodle-mark";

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
      id: HIGHLIGHT_MENU_ID,
      parentId: MENU_ID,
      title: "Highlight",
      contexts: ["selection"]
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

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (tab?.id === undefined) return;
  const type = info.menuItemId === HIGHLIGHT_MENU_ID ? "DOODLE_HIGHLIGHT_SELECTION" :
    info.menuItemId === UNDERLINE_MENU_ID ? "DOODLE_UNDERLINE_SELECTION" :
    info.menuItemId === MARK_MENU_ID ? "DOODLE_MARK_SELECTION" :
    info.menuItemId === PEN_MENU_ID ? "DOODLE_TOGGLE_PEN" : undefined;
  if (!type) return;

  // The content script owns the current selection and pen mode.
  void chrome.tabs.sendMessage(tab.id, { type }, { frameId: 0 }).catch(() => {
    // Browser-internal pages or tabs loaded before the extension may not have a listener.
  });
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
