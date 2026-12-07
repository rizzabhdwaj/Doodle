export const themeKey = "doodleTheme";
export type Theme = "light" | "dark";

export function watchTheme(element: HTMLElement, onTheme?: (theme: Theme) => void) {
  const system = matchMedia("(prefers-color-scheme: dark)");
  let preference: unknown;
  let theme: Theme;
  let revision = 0;
  function apply() {
    theme = preference === "light" || preference === "dark" ? preference : system.matches ? "dark" : "light";
    element.dataset.theme = theme;
    onTheme?.(theme);
  }
  function changed(changes: Record<string, chrome.storage.StorageChange>, area: string) {
    if (area !== "local" || !changes[themeKey]) return;
    revision++;
    preference = changes[themeKey].newValue;
    apply();
  }
  apply();
  chrome.storage.onChanged.addListener(changed);
  system.addEventListener("change", apply);
  void chrome.storage.local.get(themeKey).then((stored) => {
    if (revision) return;
    preference = stored[themeKey];
    apply();
  }).catch(console.error);
  return {
    get current() { return theme; },
    dispose() {
      revision++;
      chrome.storage.onChanged.removeListener(changed);
      system.removeEventListener("change", apply);
    }
  };
}
