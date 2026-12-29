import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ButtonLook } from "@/components/ui/button";
import { useMe } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { asksSetup } from "@/pages/first-run/state";
import { placeNow } from "@/pages/sign-in/state";
import { toolsAnswered, useChoices } from "./choices/state";
import { useKept } from "./kept";
import { stepOf, type PathPage } from "./path";
import { useSetupTools } from "./tools/state";

/** Inside a frame: how a page there says which one it is. null: it is not a page of the way, so nothing is counted. */
const Drawn = createContext<((at: PathPage | null | undefined) => void) | null>(null);
/** The page of the way (path.ts) that is open, said by the page itself. null: none, such as a page opened from Settings. */
export function useStep(at: PathPage | null, yes = true) {
  const set = useContext(Drawn);
  useLayoutEffect(() => {
    if (!yes || !set) return;
    set(at);
    return () => set(undefined);
  }, [at, yes, set]);
}

/** How the last page hands its way out to the frame's header. */
const Ended = createContext<((out: (() => void) | null) => void) | null>(null);
/** On the setup's last page: the console's name at the top leads out the same way as the page's button. */
export function useWayOut(out: () => void, ended: boolean) {
  const set = useContext(Ended), now = useRef(out);
  now.current = out;
  useLayoutEffect(() => {
    if (!ended || !set) return;
    set(() => () => now.current());
    return () => set(null);
  }, [ended, set]);
}

/** The console's name, and how far the setup is: one bar a page, and "Step n of N". The server's own first page draws the same (firstrun/web.py).
 *  home: where the name leads. A page that is no part of the first setup shows the name alone. */
export function SetupHeader({ at, home = "/", out }: { at?: PathPage | null; home?: string; /** Instead of home, for a plain press. */ out?: (() => void) | null }) {
  const me = useMe().data, product = me?.product?.name || "Tidewater", asks = asksSetup(me), c = useChoices(asks && !!at).data;
  const said = useSetupTools(asks && !!at);
  useKept(asks && !!at);
  // Until the person says "no tool", the way is counted with one, as the server's own first page does: the number of steps changes by their answer alone.
  const place = placeNow(), tools = !!c && (c.tools.length > 0 || !toolsAnswered(c, said.data));
  const s = at && c && !said.isPending && (!c.later || at === "ready") ? stepOf(at, { aws: c.signin === "aws" || place.part === "later", root: place.fits === "alone", tools }) : undefined;
  return (
    <header className="border-b border-line bg-panel">
      <div className="mx-auto flex max-w-[820px] flex-wrap items-center gap-x-5 gap-y-2 px-3.5 py-3.5 sm:px-[22px]">
        <Link to={home} onClick={(e) => { if (out && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); out(); } }} className="touch-44 min-w-0 font-serif text-[21px] leading-none [overflow-wrap:anywhere]">{product}</Link>
        {s && <>
          <span aria-hidden className="flex min-w-[120px] max-w-[520px] flex-1 gap-1">{Array.from({ length: s.of }, (_, n) => <i key={n} className={cn("h-1.5 flex-1 rounded-full", n < s.n ? "bg-accent" : "bg-line")} />)}</span>
          <p className="text-[13px] text-muted">Step {s.n} of {s.of} · {s.name}</p></>}
      </div>
    </header>
  );
}

/** The frame of every setup page: no menu, one bar at the top, one column. at: the page of the way (path.ts); without it nothing is counted.
 *  App.tsx draws it around the sign-in pages, so it stands while a page's code is fetched; a page's own, inside that one, only says which page it is. */
export function SetupFrame({ at, above, home, children }: { at?: PathPage | null; above?: ReactNode; home?: string; children: ReactNode }) {
  const inside = useContext(Drawn);
  const [said, setSaid] = useState<PathPage | null | undefined>(undefined), [out, setOut] = useState<(() => void) | null>(null);
  useStep(at ?? null, at !== undefined);
  const body = <>{above}{children}</>;
  if (inside) return body;
  return (
    <ButtonLook.Provider value>
      <div className="min-h-screen">
        <SetupHeader at={said === undefined ? at : said} home={home} out={out} />
        <main className="mx-auto flex max-w-[820px] flex-col gap-[18px] px-3.5 pb-[60px] pt-5 sm:px-[22px] sm:pb-[70px] sm:pt-7">
          <Drawn.Provider value={setSaid}><Ended.Provider value={setOut}>{body}</Ended.Provider></Drawn.Provider>
        </main>
      </div>
    </ButtonLook.Provider>
  );
}
