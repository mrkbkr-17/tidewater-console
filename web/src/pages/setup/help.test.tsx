import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HelpPair } from "./HelpPair";
import { ASSISTANTS, HELP_WORDS as W, PAGES, PARTS, stackHelp, type HelpPage } from "./help-texts";

// "?" and the star on the AWS sign-in pages: the parts one at a time, the fixed prompt, the two
// plain links, and the keyboard.
const pages = Object.keys(PAGES) as HelpPage[];
const show = (page: HelpPage) => render(<main id="content" tabIndex={-1}><h1>Page</h1><HelpPair page={page} /><button type="button">Behind</button></main>);
const button = (name: string) => screen.getByRole("button", { name });
const card = (name: string) => screen.findByRole("dialog", { name });
const copies = (how: () => Promise<void>) => {
  const write = vi.fn((_: string) => how());
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: write } });
  return write;
};
let opened: ReturnType<typeof vi.fn>;

beforeEach(() => { opened = vi.fn(() => null); vi.stubGlobal("open", opened); });
// A card still open at a test's end gives focus back a moment after it is gone: waited for, or it lands in the next test's page.
afterEach(async () => { cleanup(); await new Promise((r) => setTimeout(r)); vi.unstubAllGlobals(); Reflect.deleteProperty(navigator, "clipboard"); Reflect.deleteProperty(document, "execCommand"); });

describe("the steps", () => {
  it("goes through the five parts of adding Tidewater, there and back", async () => {
    show("add");
    await userEvent.click(button(W.how));
    const keys = PAGES.add.parts;
    for (const [i, key] of keys.entries()) {
      const c = within(await card(PARTS[key].title));
      expect(c.getByText(`Part ${i + 1} of 5`)).toBeVisible();
      expect(c.getAllByRole("listitem").map((l) => l.textContent)).toEqual([...PARTS[key].steps]);
      expect(c.getByRole("heading", { name: "What you should see" }).nextSibling).toHaveTextContent(PARTS[key].see);
      expect(c.getByRole("heading", { name: "If it looks different" }).nextSibling).toHaveTextContent(PARTS[key].different);
      expect(c.queryByRole("button", { name: "Back" }) === null).toBe(i === 0);
      if (i) expect(c.getByRole("group", { name: PARTS[key].title })).toHaveFocus();
      if (i < 4) await userEvent.click(c.getByRole("button", { name: /^Next: / }));
      else expect(c.queryByRole("button", { name: /^Next: / })).toBeNull();
    }
    await userEvent.click(button("Back"));
    expect(await card("Download a file from AWS")).toBeVisible();
  });

  it("names the next part in the button, and shows no part number where there is one part", async () => {
    show("add");
    await userEvent.click(button(W.how));
    expect(button("Next: choose the kind of application")).toBeVisible();
    cleanup();
    show("account");
    await userEvent.click(button(W.how));
    expect(await card("Find your AWS account number")).toBeVisible();
    expect(screen.queryByText(/^Part /)).toBeNull();
    expect(screen.queryByRole("button", { name: /^(Next|Back)/ })).toBeNull();
  });

  it("the drawings are hidden from screen readers", async () => {
    for (const page of ["account", "turn-on", "user"] as const) {
      show(page);
      await userEvent.click(button(W.how));
      expect(screen.getByTestId("help-drawing")).toHaveAttribute("aria-hidden", "true");
      cleanup();
    }
    show("maps");
    await userEvent.click(button(W.how));
    expect(screen.queryByTestId("help-drawing")).toBeNull();
  });
});

it("EC2's and Redshift's texts name their own stack and file, and a stack with another name has no help", () => {
  for (const tool of ["ec2", "redshift"] as const) {
    const { confirm, other } = stackHelp(`tidewater-${tool}`)!;
    expect([confirm, other]).toEqual([`${tool}-stack`, `${tool}-other-stack`]);
    for (const page of [confirm, other]) expect(PAGES[page].prompt.match(/\btidewater-\w+/g)!.every((n) => n === `tidewater-${tool}`)).toBe(true);
    expect(PAGES[confirm].prompt).toContain(`tidewater-${tool}-setup.json`);
  }
  expect(stackHelp("tidewater-s3")).toEqual({ confirm: "stack", other: "other-stack" });
  for (const page of ["stack", "other-stack", "main-account"] as const) expect(PAGES[page].prompt).not.toMatch(/tidewater(?![\w-])/);
  for (const name of ["tidewater", "files-two", "constructor", ""]) expect(stackHelp(name)).toBeUndefined();
});

describe("the prompt", () => {
  it.each(pages)("%s: the fixed text whole, copied as it is, with every step in it", async (page) => {
    const write = copies(() => Promise.resolve());
    const { container } = show(page);
    await userEvent.click(button(W.ask));
    const c = await card(W.ask);
    const { prompt, parts, task } = PAGES[page];
    expect(c.querySelector("pre")!.textContent).toBe(prompt);
    expect(within(c).getByText(`${task}. This is the whole prompt. Copy it, then paste it into the assistant you use.`)).toBeVisible();
    expect(within(c).getByText(/^Tidewater sends nothing\./)).toHaveTextContent(W.safe);
    parts.flatMap((k) => [...PARTS[k].steps]).forEach((s, i) => expect(prompt).toContain(`\n${i + 1}. ${s}\n`));
    await userEvent.click(within(c).getByRole("button", { name: "Copy prompt" }));
    expect(write.mock.calls).toEqual([[prompt]]);
    expect(await within(c).findByRole("button", { name: "Copied" })).toBeVisible();
    expect(opened).not.toHaveBeenCalled();
    expect(container).toBeInTheDocument();
  });

  it.each(["add", "ec2-stack", "ec2-other-stack", "redshift-stack", "redshift-other-stack"] as const)("%s: nothing of the person's gets in: not from the address, the browser's store or another value given to the part", async (page) => {
    const secret = "444455556666";
    window.history.replaceState(null, "", `/app/sign-in/add?number=${secret}`);
    localStorage.setItem("number", secret);
    const More = HelpPair as (p: Record<string, unknown>) => ReturnType<typeof HelpPair>;
    render(<More page={page} number={secret} name={secret} file={secret} />);
    await userEvent.click(button(W.ask));
    const c = await card(W.ask);
    expect(c.querySelector("pre")!.textContent).toBe(PAGES[page].prompt);
    expect(c.innerHTML).not.toContain(secret);
    localStorage.clear();
    window.history.replaceState(null, "", "/");
    // The texts themselves hold no account number, email address or key.
    for (const p of pages) expect(PAGES[p].prompt).not.toMatch(/\d{4}[ -]?\d{4}[ -]?\d{4}|\S@\S|AKIA/);
  });

  it.each(ASSISTANTS)("%s: copies, then opens the plain front page", async (name, href) => {
    const write = copies(() => { expect(opened).not.toHaveBeenCalled(); return Promise.resolve(); });
    show("maps");
    await userEvent.click(button(W.ask));
    const link = screen.getByRole("link", { name: `Copy and open ${name} ↗` });
    expect(link).toHaveAttribute("href", href);
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(new URL(href).pathname + new URL(href).search + new URL(href).hash).toBe("/");
    await userEvent.click(link);
    await waitFor(() => expect(opened.mock.calls).toEqual([[href, "_blank", "noopener,noreferrer"]]));
    expect(write.mock.calls).toEqual([[PAGES.maps.prompt]]);
    expect(await screen.findByRole("link", { name: `Copied. Paste it into ${name}` })).toBeVisible();
  });

  it("on plain http the older copy is used", async () => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    let got = "";
    Object.defineProperty(document, "execCommand", { configurable: true, value: () => {
      const e = new Event("copy", { bubbles: true, cancelable: true });
      Object.defineProperty(e, "clipboardData", { value: { setData: (_: string, t: string) => { got = t; } } });
      document.dispatchEvent(e);
      return true;
    } });
    show("user");
    await userEvent.click(button(W.ask));
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    await userEvent.click(button("Copy prompt"));
    expect(await screen.findByRole("button", { name: "Copied" })).toBeVisible();
    expect(got).toBe(PAGES.user.prompt);
  });

  it("a refused copy opens nothing and says how to copy by hand; the link then just opens", async () => {
    const write = copies(() => Promise.reject(new Error("no")));
    show("file");
    await userEvent.click(button(W.ask));
    const link = screen.getByRole("link", { name: "Copy and open Claude ↗" });
    await userEvent.click(link);
    expect(await screen.findByText(W.byHand)).toBeVisible();
    expect(window.getSelection()!.toString()).toBe(PAGES.file.prompt);
    expect(opened).not.toHaveBeenCalled();
    let prevented: boolean | null = null;
    const look = (e: Event) => { prevented = e.defaultPrevented; e.preventDefault(); };
    window.addEventListener("click", look);
    await userEvent.click(link);
    window.removeEventListener("click", look);
    expect(prevented).toBe(false);
    expect(write).toHaveBeenCalledTimes(1);
  });
});

describe("the keyboard", () => {
  it.each([W.how, W.ask])("%s: Esc closes and gives focus back; the page behind can't be reached", async (name) => {
    show("add");
    button(name).focus();
    await userEvent.keyboard("{Enter}");
    const c = await screen.findByRole("dialog");
    expect(screen.queryByRole("button", { name: "Behind" })).toBeNull();
    for (let i = 0; i < 9; i++) { await userEvent.tab(); expect(c.contains(document.activeElement)).toBe(true); }
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(button(name)).toHaveFocus());
  });

  it("from the steps to the prompt and back stays one card, and Esc still gives focus back to the ?", async () => {
    show("add");
    await userEvent.click(button(W.how));
    await userEvent.click(button("Still stuck? Ask an AI assistant"));
    expect(await card(W.ask)).toBeVisible();
    await userEvent.click(button("Back to the steps"));
    expect(await card("Start a new application")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(button(W.how)).toHaveFocus());
  });
});
