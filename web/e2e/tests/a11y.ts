import type { Page } from "@playwright/test";
import { weak } from "./contrast";

// What a page looks like to someone who hears it or sees it poorly: used by a11y-pages.spec.ts on every page in sample mode, and by
// signin-settings.spec.ts on a live console.

type Node = { nodeId: string; parentId?: string; ignored: boolean; role?: { value: string }; name?: { value?: string };
  childIds?: string[]; backendDOMNodeId?: number; properties?: { name: string; value: { value?: unknown } }[] };
const NAMED = new Set(["button", "link", "textbox", "searchbox", "combobox", "checkbox", "radio", "switch", "slider", "spinbutton", "menuitem",
  "menuitemcheckbox", "menuitemradio", "tab", "option", "meter", "progressbar", "img", "image", "dialog", "radiogroup", "tablist", "listbox", "menu", "table",
  "region", "navigation"]);
const INSIDE: Record<string, string[]> = { listitem: ["list"], option: ["listbox", "group", "combobox", "MenuListPopup"], tab: ["tablist"],
  row: ["table", "rowgroup", "grid"], cell: ["row"], columnheader: ["row"], menuitemcheckbox: ["menu", "group"] };

/** What a screen reader would stumble on, read from the browser's accessibility tree. */
async function heard(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const { nodes } = await cdp.send("Accessibility.getFullAXTree") as unknown as { nodes: Node[] };
  const by = new Map(nodes.map((n) => [n.nodeId, n]));
  const up = (n: Node) => { let p = by.get(n.parentId || ""); while (p && (p.ignored || ["generic", "none"].includes(p.role?.value || ""))) p = by.get(p.parentId || ""); return p; };
  const out: string[] = [];
  const marks = new Map<string, number>();
  let level = 0, tops = 0;
  const walk = async (n: Node) => {
    const role = n.role?.value || "", name = (n.name?.value || "").trim();
    if (!n.ignored) {
      if (NAMED.has(role) && !name) {
        const html = n.backendDOMNodeId ? (await cdp.send("DOM.getOuterHTML", { backendNodeId: n.backendDOMNodeId })).outerHTML.slice(0, 160) : "";
        out.push(role + " with no name: " + html);
      }
      if (INSIDE[role] && !INSIDE[role].includes(up(n)?.role?.value || "")) out.push(role + " \"" + name.slice(0, 40) + "\" is in a " + up(n)?.role?.value);
      if (["region", "navigation", "main", "complementary", "banner"].includes(role)) marks.set(role + " " + name, (marks.get(role + " " + name) || 0) + 1);
      if (role === "heading") {
        const l = Number(n.properties?.find((p) => p.name === "level")?.value.value);
        if (!name) out.push("empty heading");
        if (l === 1) tops++;
        if (level && l > level + 1) out.push("heading \"" + name.slice(0, 40) + "\" skips from level " + level + " to " + l);
        level = l;
      }
    }
    for (const c of n.childIds || []) { const k = by.get(c); if (k) await walk(k); }
  };
  if (nodes[0]) await walk(nodes[0]);
  for (const [k, v] of marks) if (v > 1) out.push(v + " landmarks called " + k);
  const open = await page.locator("[role=dialog], [role=menu]").count();   // an open card or menu hides the page behind it
  if (!open && tops !== 1) out.push(tops + " top headings");
  if (!open && !marks.has("main ")) out.push("no main landmark");
  await cdp.detach();
  return out;
}

/** Faults in the page's own labels: ids that lead nowhere or twice, controls inside controls, words shown that the spoken name leaves out. */
const labels = (page: Page) => page.evaluate(() => {
  const out: string[] = [];
  const say = (e: Element) => e.tagName.toLowerCase() + " \"" + (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 50) + "\"";
  if (!document.documentElement.lang) out.push("the page has no language");
  const ids = new Map<string, number>();
  for (const e of document.querySelectorAll("[id]")) if (!e.closest("svg")) ids.set(e.id, (ids.get(e.id) || 0) + 1);
  for (const [k, v] of ids) if (v > 1) out.push("id used " + v + " times: " + k);
  for (const a of ["aria-labelledby", "aria-describedby", "aria-controls", "aria-activedescendant", "for"])
    for (const e of document.querySelectorAll("[" + a + "]"))
      for (const id of e.getAttribute(a)!.split(/\s+/).filter(Boolean)) if (!document.getElementById(id)) out.push(a + " leads nowhere: " + say(e));
  const control = "a[href], button, input, select, textarea, [tabindex]:not([tabindex='-1'])";
  for (const e of document.querySelectorAll("button, a[href], [role=button], [role=img], [role=meter]"))
    if (e.querySelector(control)) out.push("a control inside " + say(e));
  // With a card open the whole page behind it is hidden and Tab stays in the card, so only an open page is looked at.
  if (!document.querySelector("[role=dialog], [role=menu]")) for (const e of document.querySelectorAll("[aria-hidden=true]"))
    if (e.checkVisibility() && (e.matches(control) || e.querySelector(control))) out.push("hidden from screen readers, reached by Tab: " + say(e));
  const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean);
  for (const e of document.querySelectorAll<HTMLElement>("button[aria-label], a[aria-label]")) {
    const bits: string[] = [], walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (!n.parentElement!.closest("[aria-hidden=true], svg, .sr-only") && n.parentElement!.checkVisibility()) bits.push(n.textContent!);
    const shown = plain(bits.join(" "));
    const more = (e.getAttribute("aria-describedby") || "").split(" ").map((id) => document.getElementById(id)?.innerText || "").join(" ");
    const spoken = new Set(plain(e.getAttribute("aria-label") + " " + more)), unsaid = shown.filter((w) => !spoken.has(w));
    if (e.checkVisibility() && unsaid.length) out.push("\"" + e.getAttribute("aria-label")!.slice(0, 60) + "\" does not say: " + unsaid.join(" ").slice(0, 80));
  }
  return out;
});

/** Every fault of the open page: names, order, landmarks, labels and words too weak to read. */
export const check = async (page: Page) => [...new Set([...await heard(page), ...await labels(page), ...await weak(page)])];
