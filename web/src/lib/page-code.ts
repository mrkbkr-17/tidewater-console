import { BUSY_ASKS, BUSY_WAIT_MOST, busyWait, BY_CODE, lookIn, READ_SECONDS } from "./api";
import { AWAY_POLL } from "./queries";
import { cameWell } from "./reload-once";

/** Told to the window when a page's code did not come since the console is away: shell/AwayBar.tsx looks at once and says so. */
export const NO_CODE = "tidewater-no-code";

/** A page's own code, fetched when it is first opened, with a deadline: a fetch that hangs fails like one that was
 *  dropped, and PageBoundary says so with Reload.
 *
 *  While the console is away the code cannot come, and a reload would lose what is typed on other
 *  pages: it is fetched again once the console answers. Dropped with the console there, it is fetched once more, then given up:
 *  the console may be a newer one, without this file, or a file it shares with other pages was dropped, which only a reload gets
 *  again: `page` names it for that (lib/reload-once.ts).
 *
 *  While the console is busy the file is refused like any request (429 with Retry-After, tidewater_console/held.py), and the
 *  browser does not say why its fetch failed. The look whether the console is there gets the same busy answer: the code is asked
 *  for again after the wait it names, like a read (lib/api.ts), and that does not count as the try with the console there. Still
 *  busy after BUSY_ASKS more tries, or a longer wait named: CodeBusy, and PageBoundary says busy. */
export async function pageCode<T>(load: () => Promise<T>, page?: string): Promise<T> {
  for (let again = false, busy = 0, n = 1, next = load; ; n++) {
    try {
      const code = await inTime(next);
      if (page) cameWell(page);
      return code;
    } catch (e) {
      const file = failedFile(e);
      if (file) next = () => fetchCode(`${file}?again=${n}`) as Promise<T>;
      if (e instanceof TooLate) throw e;
      const seen = await lookIn();
      if (seen.busy !== undefined) {
        if (seen.busy > BUSY_WAIT_MOST || busy >= BUSY_ASKS) throw new CodeBusy();
        busy++;
        const wait = busyWait(seen.busy);
        await new Promise((go) => setTimeout(go, wait));
      } else if (seen.who === undefined) { window.dispatchEvent(new Event(NO_CODE)); await new Promise((go) => setTimeout(go, AWAY_POLL)); again = false; }
      else if (again) {
        if (page && e instanceof Error) gaveUp.set(e, page);
        throw e;
      }
      else again = true;
    }
  }
}

const gaveUp = new WeakMap<Error, string>();
/** The page whose code did not come, twice, with the console there; null for any other failure, a fetch that hung too. */
export const pageGivenUp = (e: unknown): string | null => (e instanceof Error && gaveUp.get(e)) || null;

/** Where the console's own files are. */
const OWN_FILES = "/app/assets/";

/** The file a browser names in its failure, when it is one of the console's own. Chromium remembers that an address failed and never
 *  fetches it again in this page, so it is asked for under another one; what the file itself needs keeps its own address, so
 *  nothing is loaded twice. A browser that names none (Safari) is asked for the same address again. */
export function failedFile(e: unknown): string | null {
  const named = /https?:\/\/[^\s?#]+\.js/.exec(e instanceof Error ? e.message : "")?.[0];
  return named && named.startsWith(window.location.origin + OWN_FILES) ? named : null;
}
const fetchCode = (file: string): Promise<unknown> => import(/* @vite-ignore */ file);

/** A page's code that did not come because the console stayed busy: nothing is wrong with the page or this tab. */
export class CodeBusy extends Error {
  constructor() { super(BY_CODE[429]); this.name = "CodeBusy"; }
}

class TooLate extends Error {}
function inTime<T>(load: () => Promise<T>): Promise<T> {
  return new Promise<T>((done, fail) => {
    const t = setTimeout(() => fail(new TooLate("error loading dynamically imported module: no answer in time")), READ_SECONDS * 1000);
    load().then(done, fail).finally(() => clearTimeout(t));
  });
}
