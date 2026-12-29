// The console's looks: Light, the default, and eight more, in the order the picker shows them. A browser with nothing saved, or a name
// that is not in the list, opens as Light. The look is data-theme on <html>, always set; its colours are in styles/tokens.css. Remembered in this browser only. Settings > Appearance hears a
// change at once, and another tab of the console follows through the storage event. With storage off or full the look
// lasts for this visit and a reload shows Light (lib/stored.ts).
import { keep, stored } from "./stored";
export type Theme = "light" | "cool" | "tide" | "slate" | "dark" | "dim" | "midnight" | "contrast-dark" | "color-safe";
/** An older name that stays: browsers have their choice saved under it. */
const KEY = "edw-theme";
const EVENT = "tidewater-theme";
/** The look of a browser with nothing saved. */
export const DEFAULT_THEME: Theme = "light";

/** The picker's list, in its order. `dark` looks are also named in index.html, tailwind.config.js, tokens.css and contrast.css. */
export const THEMES: { value: Theme; label: string; about: string; dark: boolean }[] = [
  { value: "light", label: "Light", about: "Warm paper page, white cards.", dark: false },
  { value: "cool", label: "Cool light", about: "White and cool grey, like most cloud consoles.", dark: false },
  { value: "tide", label: "Tide", about: "The tidewater.tools look: sea-green on a pale page.", dark: false },
  { value: "slate", label: "Slate", about: "A calm blue-grey dark with pastel inks.", dark: true },
  { value: "dark", label: "Dark", about: "Near-black, with soft white text.", dark: true },
  { value: "dim", label: "Dim", about: "A softer grey dark, easier in a bright room.", dark: true },
  { value: "midnight", label: "Midnight", about: "A deep navy dark with blue-tinted cards.", dark: true },
  { value: "contrast-dark", label: "High contrast dark", about: "White on black, stronger lines.", dark: true },
  { value: "color-safe", label: "Color-blind safe", about: "Blue, yellow and orange, with a shape for each state.", dark: false },
];

/** The look this browser keeps, or the default. */
export function savedTheme(): Theme {
  const kept = stored(KEY);
  return THEMES.find((t) => t.value === kept)?.value ?? DEFAULT_THEME;
}

/** A buyer's theme file written before the solid colours sets only --accent, --ok, --warn or --crit. Their bars, dots and main
 *  buttons take its colour too: what the file changes, without its solid one, is named in data-own (styles/tokens.css). */
function followBuyer() {
  const root = document.documentElement;
  delete root.dataset.own;
  const sheet = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"][href$="/app/theme.css"]')?.sheet;
  if (!sheet?.cssRules.length) return;
  const read = () => { const css = getComputedStyle(root); return ["accent", "ok", "warn", "crit"].map((k) => [k, css.getPropertyValue("--" + k), css.getPropertyValue(`--${k}-solid`)]); };
  const theirs = read();
  sheet.disabled = true;
  const ours = read();
  sheet.disabled = false;
  const own = theirs.filter(([, ink, solid], i) => ink !== ours[i][1] && solid === ours[i][2]).map(([k]) => k);
  if (own.length) root.dataset.own = own.join(" ");
}

/** Puts the theme on the page only (no saving, no event): used at start-up and when another tab changed it. */
export function showTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  followBuyer();
}

/** When the console starts: shows the saved look. */
export const startTheme = () => showTheme(savedTheme());

/** Shows a look, keeps it in this browser and tells the rest of the page. */
export function applyTheme(theme: Theme) {
  showTheme(theme);
  keep(KEY, theme);
  window.dispatchEvent(new CustomEvent(EVENT, { detail: theme }));
}

/** Calls back with the theme whenever it changes here or in another tab. Returns the unsubscribe. */
export function onThemeChange(fn: (t: Theme) => void): () => void {
  const here = (e: Event) => fn((e as CustomEvent<Theme>).detail);
  const other = (e: StorageEvent) => {
    if (e.key !== KEY && e.key !== null) return;
    const t = savedTheme();
    showTheme(t);
    fn(t);
  };
  window.addEventListener(EVENT, here);
  window.addEventListener("storage", other);
  return () => { window.removeEventListener(EVENT, here); window.removeEventListener("storage", other); };
}
