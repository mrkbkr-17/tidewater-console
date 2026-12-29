import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { arrowKeys } from "@/lib/focus";
import { isOwnSearchKey, isTyping, SHORTCUTS, shortcutOf } from "@/lib/shortcuts";

// Keyboard shortcuts: never from a field, listed on a card, and the same on a
// Mac and on Windows.

const on = (platform: string) => vi.spyOn(window.navigator, "platform", "get").mockReturnValue(platform);
const MAC = "MacIntel", WINDOWS = "Win32";
const added: HTMLElement[] = [];
const put = (html: string) => {
  const d = document.createElement("div");
  d.innerHTML = html;
  document.body.appendChild(d);
  added.push(d);
  return d.firstElementChild as HTMLElement;
};
/** What a press on an element means, as the console's own listener sees it. */
function press(at: HTMLElement, init: KeyboardEventInit, before?: (e: KeyboardEvent) => void) {
  let got: ReturnType<typeof shortcutOf> = null;
  const hear = (e: KeyboardEvent) => { before?.(e); got = shortcutOf(e); };
  window.addEventListener("keydown", hear);
  at.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, composed: true, ...init }));
  window.removeEventListener("keydown", hear);
  return got;
}
const PRESSES: KeyboardEventInit[] = [{ key: "k", ctrlKey: true }, { key: "k", metaKey: true }, { key: "/" }, { key: "?", shiftKey: true }];

beforeEach(() => localStorage.clear());
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); added.splice(0).forEach((e) => e.remove()); localStorage.clear(); });

describe("which press is a shortcut", () => {
  for (const platform of [MAC, WINDOWS]) {
    it(`outside a field all four work (${platform})`, () => {
      on(platform);
      expect(PRESSES.map((p) => press(document.body, p))).toEqual(["search", "search", "search", "help"]);
    });
    for (const html of ["<input>", '<input type="search">', '<input type="number">', '<input type="date">', "<input readonly>", "<textarea></textarea>",
      "<select><option>a</option></select>", '<div contenteditable="true"></div>', '<div role="textbox" tabindex="0"></div>']) {
      it(`none from ${html} (${platform})`, () => {
        on(platform);
        const at = put(html);
        expect(isTyping(at)).toBe(true);
        expect(PRESSES.map((p) => press(at, p))).toEqual([null, null, null, null]);
      });
    }
  }

  it("a box to tick, a slider and a button are not typed in", () => {
    for (const html of ['<input type="checkbox">', '<input type="radio">', '<input type="range">', "<button>a</button>"]) {
      expect(press(put(html), { key: "/" }), html).toBe("search");
    }
    expect(isTyping(null)).toBe(false);
  });

  it("a box inside a part that hides its insides counts as a field", () => {
    const host = put("<div></div>");
    const box = document.createElement("input");
    host.attachShadow({ mode: "open" }).appendChild(box);
    expect(press(box, { key: "/" })).toBeNull();
  });

  it("other keys held, a key held down, a half-made letter or a press already used are not shortcuts", () => {
    const no: KeyboardEventInit[] = [{ key: "k" }, { key: "K", ctrlKey: true, shiftKey: true }, { key: "k", ctrlKey: true, altKey: true },
      { key: "k", ctrlKey: true, metaKey: true }, { key: "/", ctrlKey: true }, { key: "/", metaKey: true }, { key: "/", altKey: true },
      { key: "?", ctrlKey: true, shiftKey: true }, { key: "k", ctrlKey: true, repeat: true }, { key: "/", repeat: true },
      { key: "/", isComposing: true }];
    for (const p of no) expect(press(document.body, p), JSON.stringify(p)).toBeNull();
    expect(press(document.body, { key: "/" }, (e) => e.preventDefault())).toBeNull();
  });

  it("goes by the letter; by K's place only where the keyboard has other letters", () => {
    expect(press(document.body, { key: "K", ctrlKey: true })).toBe("search"); // Caps Lock
    expect(press(document.body, { key: "/", code: "Digit7", shiftKey: true })).toBe("search"); // German
    expect(press(document.body, { key: "л", code: "KeyK", ctrlKey: true })).toBe("search"); // Russian
    expect(press(document.body, { key: "t", code: "KeyK", ctrlKey: true })).toBeNull(); // Dvorak: that is Ctrl T
  });

  it("in the search box only the computer's own key counts: Ctrl K on a Mac deletes to the end of the line", () => {
    const ctrl = new KeyboardEvent("keydown", { key: "k", ctrlKey: true }), cmd = new KeyboardEvent("keydown", { key: "k", metaKey: true });
    on(MAC);
    expect([isOwnSearchKey(ctrl), isOwnSearchKey(cmd)]).toEqual([false, true]);
    on(WINDOWS);
    expect([isOwnSearchKey(ctrl), isOwnSearchKey(cmd)]).toEqual([true, false]);
  });
});

it("a group's arrow keys leave Alt ← and ⌘ ← to the browser (Back)", () => {
  const group = put('<div><button role="radio">a</button><button role="radio">b</button></div>');
  const [a, b] = [...group.querySelectorAll("button")];
  a.focus();
  const go = (more: object) => {
    const preventDefault = vi.fn();
    arrowKeys("radio")({ key: "ArrowLeft", currentTarget: group, target: a, preventDefault, ...more } as never);
    return preventDefault.mock.calls.length;
  };
  expect([go({ altKey: true }), go({ metaKey: true }), go({ ctrlKey: true })]).toEqual([0, 0, 0]);
  expect(a).toHaveFocus();
  expect(go({})).toBe(1);
  expect(b).toHaveFocus();
});

describe("in the console", () => {
  const start = async () => {
    mockApi({ "/api/v1/plugins": { plugins: [] }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
      "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] } });
    openAt("/settings/appearance");
    await screen.findByRole("navigation", { name: "Main" });
    await screen.findByRole("heading", { level: 1 });
  };
  const help = () => screen.queryByRole("dialog", { name: "Keyboard shortcuts" });
  const search = () => screen.queryByRole("dialog", { name: "Command menu" });

  for (const [platform, key] of [[MAC, "⌘"], [WINDOWS, "Ctrl"]]) {
    it(`? lists every shortcut with this computer's keys, and closes it again (${platform})`, async () => {
      on(platform);
      await start();
      expect(screen.getByRole("button", { name: /Search or jump to/ })).toHaveTextContent(`${key} K`);
      await userEvent.keyboard("?");
      const card = within(help()!);
      for (const g of SHORTCUTS) {
        expect(card.getByRole("heading", { name: g.where })).toBeInTheDocument();
        for (const l of g.lines) {
          const row = card.getByText(l.what).parentElement!;
          expect([...row.querySelectorAll("kbd")].map((k) => k.textContent)).toEqual(l.keys.map((k) => k.join(" ").replace("Mod", key)));
        }
      }
      expect(help()).not.toHaveTextContent(platform === MAC ? "Ctrl" : "⌘");
      await userEvent.keyboard("?");
      expect(help()).toBeNull();
    });
  }

  it("one at a time: / and Ctrl K go from the list to search, and search's foot goes back to the list", async () => {
    await start();
    await userEvent.keyboard("?");
    await userEvent.keyboard("{Control>}k{/Control}");
    expect(search()).toBeInTheDocument();
    expect(help()).toBeNull();
    await userEvent.click(within(search()!).getByRole("button", { name: "Keyboard shortcuts" }));
    expect(help()).toBeInTheDocument();
    expect(search()).toBeNull();
    await userEvent.keyboard("{Escape}");
    expect(help()).toBeNull();
  });

  it("? and / are letters in the search box; Enter that ends a half-made letter opens nothing", async () => {
    await start();
    await userEvent.keyboard("/");
    const box = screen.getByRole("combobox");
    await userEvent.keyboard("a?/");
    expect(box).toHaveValue("a?/");
    expect(help()).toBeNull();
    await userEvent.clear(box);
    fireEvent.keyDown(box, { key: "Enter", isComposing: true });
    expect(search()).toBeInTheDocument();
  });

  it("on a Mac Ctrl K in the search box is the Mac's own and ⌘ K closes it; held down, it closes nothing", async () => {
    on(MAC);
    await start();
    act(() => { document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true })); });
    const box = screen.getByRole("combobox");
    // fireEvent answers false when the press was taken from the browser.
    expect(fireEvent.keyDown(box, { key: "k", ctrlKey: true })).toBe(true);
    fireEvent.keyDown(box, { key: "k", metaKey: true, repeat: true });
    expect(search()).toBeInTheDocument();
    expect(fireEvent.keyDown(box, { key: "k", metaKey: true })).toBe(false);
    expect(search()).toBeNull();
  });
});
