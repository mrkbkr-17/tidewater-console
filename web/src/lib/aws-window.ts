// The one place that opens a page of AWS.
// All of them use one window beside Tidewater, so a press never adds one more.
// Links go through components/ui/out-link.tsx, which asks here; a button whose address the server still has to give uses `leave`.
// aws-window.test.tsx fails when another file opens a window or a tab by itself.

import { randomName } from "./random-name";

/** Where AWS's own pages are: the console, its sign-in, the sign-in pages of IAM Identity Center, the China and GovCloud ones. */
const SITES = ["aws.amazon.com", "amazonaws.com", "awsapps.com", "app.aws", "amazonaws.cn", "amazonaws-us-gov.com"];

/** Whether an address is one of AWS's own pages, over https. Anything that is no address is not. */
export function isAws(url: unknown): boolean {
  if (typeof url !== "string") return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && SITES.some((s) => u.hostname === s || u.hostname.endsWith("." + s));
  } catch { return false; }
}

/** A window of its own, in the middle of the screen. A browser or a phone that has no such windows opens a tab instead, by itself. */
function look(): string {
  const { availWidth: w = 0, availHeight: h = 0, availLeft: x = 0, availTop: y = 0 } = window.screen as Screen & { availLeft?: number; availTop?: number };   // x, y: which of several screens
  const size = (most: number, there: number) => (there > 0 ? Math.min(most, there) : most);
  const width = size(1200, w), height = size(900, h);
  return `popup,width=${width},height=${height},left=${x + Math.max(0, Math.round((w - width) / 2))},top=${y + Math.max(0, Math.round((h - height) / 2))}`;
}

/** The one window of AWS that this page opened. Kept in memory only: after this page was loaded again the next press opens one more, once. */
let kept: Window | null = null;

/** AWS gets no way to move or read Tidewater's page, and browsers differ in what that takes (seen in a real Chromium, WebKit and Firefox):
 *  - Chrome, Edge and Safari send a window to another address only while it has an opener of this page's own. So it is opened from an empty,
 *    closed-in frame of this page. AWS's page reaches that frame and nothing else: the browser refuses it the page around.
 *  - Firefox needs no opener for that, and would let AWS's page move the page around the frame. So there, and in any browser not known, the way
 *    back is cut. One that then may not send the window on opens a new one at each press. */
const byFrame = () => navigator.userAgent.includes("AppleWebKit/");
let frame: HTMLIFrameElement | null = null;
function fromFrame(): Window | null {
  if (!frame?.isConnected) {
    frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-same-origin allow-popups allow-popups-to-escape-sandbox");   // no scripts, no way to the page around it
    frame.hidden = true;
    document.body.append(frame);
  }
  return frame.contentWindow;
}
/** The frame is there before anybody presses: Chrome counts a press only for the frames that stand on the page at that moment, and holds back a
 *  window that a newer one opens. Without it the first press after each load of the page gives a tab, or nothing. */
if (byFrame()) {
  if (document.body) fromFrame(); else document.addEventListener("DOMContentLoaded", () => fromFrame(), { once: true });
}

/** What the frame calls its window, another name for each: a name used twice would take a window where Tidewater came back. */
let called = "";
const newName = () => "aws-" + randomName(8);
function fresh(): Window | null {
  const by = byFrame() ? fromFrame() : null;
  const w = window.open.call(by ?? window, "about:blank", by ? (called = newName()) : "_blank", look());   // `by` opens it, so `by` is its opener
  if (w && !by) try { w.opener = null; } catch { /* a browser that does not let it be set */ }
  return w;
}

/** The window, when it is still there. "closed" is also what a browser says when AWS cut the tie (its pages may ask for a window of their own). When AWS has
 *  brought Tidewater back in it, the person goes on there: that page is left alone. */
function there(): Window | null {
  if (!kept || kept.closed) return null;
  try { if (kept.location.href.startsWith(window.location.origin + "/")) return null; } catch { /* another site's page: AWS's, or where the person went */ }
  return kept;
}

/** How a page opens AWS: `tab` at the press, `done` once the person is back. */
export const leave = {
  /** AWS's window: the one that is there, brought to the front, or a new, empty one. Asked for while the press still counts as the person's
   *  own: a browser holds back a window opened after the server has answered. AWS's page goes in it once its address is known. When there
   *  is none, a new window is shut again and one that was there keeps its page. null: the browser opened none. */
  tab(): { to(url: string): void; shut(): void } | null {
    const old = there();
    const w = old ?? fresh();
    if (!w) return null;
    kept = w;
    if (!old) return { to: (url) => w.location.replace(url), shut: () => w.close() };
    const by = byFrame() ? fromFrame() : null;
    if (!by) old.focus();
    return {
      to(url) {
        // Chrome does not bring a window to the front for a page that isn't its opener, so the frame sends it on, by its name: that does both.
        // Should the name be gone, this opens a new one.
        const w = by && window.open.call(by, url, called, look());
        if (w) { kept = w; return; }
        try { old.location.href = url; }   // not replace: Back in that window still leads to the page before
        catch { kept = fresh(); kept?.location.replace(url); }   // a browser that holds on to it but may not send it
      },
      shut: () => window.focus(),
    };
  },
  /** This page goes on after AWS (lib/one-window.ts): the window it opened is closed when Tidewater came back in it, never on a page of AWS. */
  done(): void {
    try { if (kept && !kept.closed && kept.location.href.startsWith(window.location.origin + "/")) kept.close(); } catch { /* another site's page */ }
  },
};
