import type { PageState } from "../shared/types";

const toggle = document.querySelector<HTMLButtonElement>("#toggle")!;
const status = document.querySelector<HTMLDivElement>("#status")!;

async function activeTab() {
  // The popup can only control the currently focused browser tab.
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0];
}

async function send<T>(type: string): Promise<T> {
  const tab = await activeTab();
  if (!tab.id) throw new Error("No active tab");

  return chrome.tabs.sendMessage(tab.id, { type });
}

function update(state: PageState): void {
  toggle.textContent = state.enabled ? "Doodle: ON" : "Doodle: OFF";
  status.textContent = `${state.annotations.length} highlight${
    state.annotations.length === 1 ? "" : "s"
  } on this page`;
}

async function init() {
  try {
    const state = await send<PageState>("DOODLE_GET_STATE");
    update(state);
  } catch {
    toggle.textContent = "Unavailable";
    status.textContent = "This page does not allow extensions.";
  }
}

toggle.addEventListener("click", async () => {
  const state = await send<{ enabled: boolean }>("DOODLE_TOGGLE");

  const current = await send<PageState>("DOODLE_GET_STATE");
  update({ ...current, enabled: state.enabled });
});

void init();
