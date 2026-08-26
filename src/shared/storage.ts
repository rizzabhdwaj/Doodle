import type { PageState } from "./types";

export function pageKey(url = location.href): string {
  const parsed = new URL(url);
  // Hashes usually represent UI state/anchors, not a different document.
  return `${parsed.origin}${parsed.pathname}${parsed.search}`;
}

export async function getPageState(url = location.href): Promise<PageState> {
  const key = pageKey(url);
  const result = await chrome.storage.local.get(key);
  return (result[key] as PageState | undefined) ?? {
    enabled: true,
    annotations: []
  };
}

export async function setPageState(
  state: PageState,
  url = location.href
): Promise<void> {
  await chrome.storage.local.set({ [pageKey(url)]: state });
}
