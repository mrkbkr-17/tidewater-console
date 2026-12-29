import { fireEvent, render, screen } from "@testing-library/react";
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AwsAddress, OutLink } from "@/components/ui/out-link";
import { ASSISTANTS } from "@/pages/setup/help-texts";
import { isAws, leave } from "./aws-window";

// Every page of AWS opens in a window of its own, from one place, and Tidewater's page stays. Nothing is opened here.

const AWS = "https://console.aws.amazon.com/singlesignon";
const made = () => ({ opener: window as unknown, location: { replace: vi.fn(), href: "about:blank" }, close: vi.fn(), focus: vi.fn(), closed: false });
type Made = ReturnType<typeof made>;
let last: Made[] = [];   // closed after each test, as the one window is kept from press to press
const opens = (...w: (Made | null)[]) => {
  last.push(...w.filter((x) => x !== null));
  const open = vi.spyOn(window, "open");
  w.slice(0, -1).forEach((x) => open.mockReturnValueOnce(x as unknown as Window | null));
  return open.mockReturnValue(w[w.length - 1] as unknown as Window | null);
};
const browser = (name: string) => vi.spyOn(navigator, "userAgent", "get").mockReturnValue(name);
const CHROME = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36", FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
/** Presses the link; true: the browser was left to follow it itself. It is stopped there, so nothing asks AWS. */
const click = (init: MouseEventInit = {}) => {
  let left = false;
  window.addEventListener("click", (e) => { left = !e.defaultPrevented; e.preventDefault(); }, { once: true });
  fireEvent.click(screen.getByRole("link"), { button: 0, ...init });
  return left;
};
afterEach(() => { last.forEach((w) => { w.closed = true; }); last = []; vi.restoreAllMocks(); });

it.each([[AWS, true], ["https://example.awsapps.com/start", true], ["https://aws.amazon.com", true], ["https://eu-west-1.console.aws.amazon.com/x#/y", true], ["https://console.amazonaws-us-gov.com/", true],
  ["http://console.aws.amazon.com/", false], ["https://aws.amazon.com.example.org/", false], ["https://notaws.amazon.com/", false], ["javascript:alert(1)", false], ["/app/", false], [null, false]])("%s is AWS: %s", (url, yes) => {
  expect(isAws(url)).toBe(yes);
});

describe("a link to AWS", () => {
  it("opens a window of its own that has no hold on this page, and this page stays", () => {
    browser(FIREFOX);
    const w = made(), open = opens(w), pressed = vi.fn();
    render(<OutLink href={AWS} onClick={pressed}>AWS</OutLink>);
    expect(click()).toBe(false);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith("about:blank", "_blank", expect.stringMatching(/^popup,width=\d+,height=\d+,left=-?\d+,top=-?\d+$/));
    expect(w.opener).toBeNull();
    expect(w.location.replace).toHaveBeenCalledWith(AWS);
    expect(pressed).toHaveBeenCalledTimes(1);
  });
  it("stays a real link: other clicks, and a browser that opens no window, follow it into a new tab", () => {
    const open = opens(null);
    render(<OutLink href={AWS}>AWS</OutLink>);
    const a = screen.getByRole("link");
    expect([a.getAttribute("href"), a.getAttribute("target"), a.getAttribute("rel")]).toEqual([AWS, "_blank", "noopener noreferrer"]);
    for (const other of [{ button: 1 }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }]) expect(click(other)).toBe(true);
    expect(open).not.toHaveBeenCalled();
    expect(click()).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
  });
  it("to another site opens a new tab, as before", () => {
    const open = opens(made());
    render(<OutLink href="https://example.org/">Elsewhere</OutLink>);
    expect(click()).toBe(true);
    expect(open).not.toHaveBeenCalled();
  });
  it("the address itself can be shown and pressed", () => {
    render(<AwsAddress url={AWS} />);
    expect(screen.getByRole("link", { name: AWS })).toHaveAttribute("href", AWS);
  });
});

it("a window opened before the address is known is shut when there is none; null when the browser opened none", () => {
  const w = made(), open = opens(w);
  leave.tab()!.shut();
  expect(w.close).toHaveBeenCalled();
  w.closed = true;
  open.mockReturnValue(null);
  expect(leave.tab()).toBeNull();
});

describe("one window for every press", () => {
  const to = (url: string) => leave.tab()!.to(url);
  it("is used again and brought to the front; closed by hand or cut off by AWS, there is a new one", () => {
    const a = made(), b = made(), open = opens(a, b);
    to(AWS);
    to(AWS + "#two");
    expect(open).toHaveBeenCalledTimes(1);
    expect([a.location.href, a.focus.mock.calls.length]).toEqual([AWS + "#two", 1]);
    a.closed = true;
    to(AWS);
    expect(open).toHaveBeenCalledTimes(2);
    expect(b.location.replace).toHaveBeenCalledWith(AWS);
  });
  it("keeps its page when there is no address this time", () => {
    const a = made();
    opens(a);
    vi.spyOn(window, "focus").mockImplementation(() => {});
    to(AWS);
    leave.tab()!.shut();
    expect(a.close).not.toHaveBeenCalled();
  });
  it("is left alone when AWS brought Tidewater back in it", () => {
    const a = made(), b = made(), open = opens(a, b);
    to(AWS);
    a.location.href = window.location.origin + "/app/";
    to(AWS);
    expect([open.mock.calls.length, a.location.href]).toEqual([2, window.location.origin + "/app/"]);
  });
  it("is replaced when the browser may not send it on", () => {
    const a = made(), b = made();
    opens(a, b);
    to(AWS);
    Object.defineProperty(a.location, "href", { get: () => { throw new Error("another site"); }, set: () => { throw new Error("refused"); } });
    to(AWS);
    expect(b.location.replace).toHaveBeenCalledWith(AWS);
  });
  it("in Chrome is opened by an empty, closed-in frame, never by this page", () => {
    browser(CHROME);
    const inside = {} as Window, open = opens(made());   // this test's browser gives a frame no window
    vi.spyOn(HTMLIFrameElement.prototype, "contentWindow", "get").mockReturnValue(inside);
    to(AWS);
    const frame = document.querySelector("iframe")!;
    expect(open.mock.contexts[0]).toBe(inside);
    expect([frame.getAttribute("src"), frame.getAttribute("sandbox")]).toEqual([null, "allow-same-origin allow-popups allow-popups-to-escape-sandbox"]);
  });
  // Without that frame AWS opens in a tab: Chrome counts a press only for the frames that are there when it happens.
  it("in Chrome the frame is there once the page is loaded, before any press; in Firefox there is none", async () => {
    for (const [name, frames] of [[CHROME, 1], [FIREFOX, 0]] as const) {
      document.querySelectorAll("iframe").forEach((f) => f.remove());
      browser(name);
      vi.resetModules();
      await import("./aws-window");
      expect(document.querySelectorAll("iframe[sandbox]")).toHaveLength(frames);
    }
  });
  it("in Chrome is sent on by that frame, by its name, which also brings it to the front; without the name there is a new one", () => {
    browser(CHROME);
    const inside = {} as Window, a = made(), b = made(), open = opens(a, a, b, b);
    vi.spyOn(HTMLIFrameElement.prototype, "contentWindow", "get").mockReturnValue(inside);
    to(AWS);
    const name = open.mock.calls[0]![1];
    expect(name).toMatch(/^aws-[0-9a-f]{16}$/);
    to(AWS + "#two");
    expect([open.mock.contexts[1], ...open.mock.calls[1]!.slice(0, 2)]).toEqual([inside, AWS + "#two", name]);
    to(AWS + "#three");   // AWS's page gave its window another name: the browser opened b
    a.closed = true;
    to(AWS + "#four");   // b is the one that is kept
    expect(open.mock.calls.map((c) => c[0])).toEqual(["about:blank", AWS + "#two", AWS + "#three", AWS + "#four"]);
  });
});

describe("no page opens AWS by itself", () => {
  const files = readdirSync("src", { recursive: true, encoding: "utf-8" }).filter((f) => /\.tsx?$/.test(f) && !/\.test\.|^test\/|testkit/.test(f));
  const code = (f: string) => readFileSync("src/" + f, "utf-8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/ .*$/gm, "");
  const having = (what: RegExp) => files.filter((f) => what.test(code(f))).sort();
  const HERE = "lib/aws-window.ts", LINK = "components/ui/out-link.tsx";
  // The others, and what they open. A new one here is no way to AWS, or it goes through OutLink or `leave`.
  const FILE = "components/blocks/files-view.tsx";       // a download the browser saves
  const AGAIN = "shell/SignInPrompt.tsx";                // Tidewater's own sign-in
  const HELP = "pages/setup/HelpPair.tsx";               // the AI assistants

  it("windows and tabs", () => {
    expect(files.length).toBeGreaterThan(200);
    expect(having(/\bopen\(\s*[^)]*_blank|window\.open\b/)).toEqual([HERE, HELP].sort());
    expect(having(/_blank/)).toEqual([FILE, LINK, HERE, HELP, AGAIN].sort());
    expect(ASSISTANTS.map(([, href]) => isAws(href))).toEqual(ASSISTANTS.map(() => false));
  });
  it("links drawn without OutLink are Tidewater's own, or the AI assistants'", () => {
    expect(having(/<a[\s>]/)).toEqual(["components/blocks/files-sign-in.tsx", "components/blocks/not-here.tsx", LINK, HELP, "pages/sign-in/SignIn.tsx", "shell/MeProblem.tsx", "shell/ReportBug.tsx", "shell/Shell.tsx", AGAIN].sort());
    for (const f of files.filter((f) => f !== LINK)) for (const [tag] of code(f).matchAll(/<(?:a|Link|form)\s[^>]*>/g)) expect(tag, f).not.toMatch(/aws\.amazon|awsapps|amazonaws/);
  });
  it("this page is left only for signing in and out, the sign-in test, which come back to it, and to go on after AWS", () => {
    expect(having(/location\s*\.\s*(?:assign|replace)\(|window\.location(?:\.href)?\s*=[^=]/)).toEqual([HERE, "lib/api.ts", "lib/one-window.ts", "lib/queries.ts", "pages/setup/back/BackPage.tsx", "pages/setup/budget/state.ts", "pages/first-run/FirstRun.tsx", "pages/people/GroupPages.tsx", "pages/setup/end.ts",
      "pages/sign-in/Setup.tsx", "pages/sign-in/SignIn.tsx", "pages/sign-in/parts.tsx", "shell/SignInPrompt.tsx"].sort());
  });
});
