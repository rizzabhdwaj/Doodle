const MENU_ID = "doodle";
const HIGHLIGHT_MENU_ID = "doodle-highlight";

function createContextMenus(): void {
  // Remove old entries first. This makes reloading the unpacked extension safe
  // and prevents duplicate-id errors after changing the menu code.
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ID,
      title: "Doodle",
      contexts: ["selection"]
    });

    chrome.contextMenus.create({
      id: HIGHLIGHT_MENU_ID,
      parentId: MENU_ID,
      title: "Highlight",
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
  if (info.menuItemId !== HIGHLIGHT_MENU_ID || tab?.id === undefined) return;

  // The content script owns the current selection and the highlight logic.
  void chrome.tabs.sendMessage(tab.id, { type: "DOODLE_HIGHLIGHT_SELECTION" });
});
