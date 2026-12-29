import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Loading } from "@/components/blocks/page-head";
import { Button } from "@/components/ui/button";
import { another, call, goOnHere, look, open, watchTaken, type Look } from "@/lib/one-window";
import { known } from "@/pages/setup/tools/state";
import { T } from "@/pages/setup/tools/words";
import { W } from "./words";

// AWS sent the person back in this window while another one of theirs waits (lib/one-window.ts). That one goes on; this one closes, or
// says so where the browser does not let it. When none answers, this one goes on, as it always did.

/** Where AWS's link leads while a window waits (tidewater_console/tool_steps/windows.py). */
export const BACK = "/setup/back";
/** How long the other window has to answer: when the server heard of it just now, and else. */
export const wait = { soon: 6000, else: 1200, every: 250 };

/** The frame of this page: it has no menu. */
const Main = ({ children }: { children: ReactNode }) => <main className="mx-auto flex w-full max-w-[700px] flex-col gap-4 px-4 py-6">{children}</main>;

const titled = (tool?: Look["tool"]) => (tool ? W.tool(T.tools[known(tool.id)]?.[0] ?? tool.name) : W.title);

/** known: what the server said of this landing already; else it is asked here, and the words are there once it answers. */
export function GoesOnThere({ landing, known, here }: { landing: string; known?: Look; here: () => void }) {
  const head = useRef<HTMLHeadingElement>(null);
  const [said, setSaid] = useState<Partial<Look> | undefined>(known);
  const title = said && titled(said.tool);
  useEffect(() => {
    if (said) return;
    let off = false;
    void look(landing).then((now) => { if (!off) setSaid(now ?? {}); });
    return () => { off = true; };
  }, [landing, said]);
  // Not useWindowTitle: it asks who is signed in, and where nobody is that would lead away to the sign-in.
  useEffect(() => { if (title) { document.title = title; window.scrollTo?.(0, 0); head.current?.focus({ preventScroll: true }); } }, [title]);
  if (!said) return <Main><Loading what={W.loading} /></Main>;
  return (
    <Main>
      <div><h1 ref={head} tabIndex={-1} className="page-title text-title outline-none">{title}</h1>
        <p className="mt-2 max-w-[620px] text-[14.5px] text-muted">{said.unfinished ? W.unfinished : W.lead}</p></div>
      <div className="flex flex-wrap items-center gap-3 text-caption text-muted"><span>{W.lost}</span><Button onClick={here}>{W.here}</Button></div>
    </Main>
  );
}

/** To the sign-in and back to this page: only somebody signed in goes on. */
const signIn = (landing: string) => window.location.replace("/signin/start?next=" + encodeURIComponent(`/app${BACK}?landing=${landing}`));
async function onHere(landing: string): Promise<void> {
  const to = await goOnHere(landing, true);
  if (to) { open.to(to); return; }
  const now = await look(landing);
  if (now && !now.signed_in) signIn(landing); else if (now === null) open.to("/app/first-run");
}

/** The page AWS's link opens. It waits a moment for the other window, and goes on here when none answers. */
export function BackPage() {
  const [landing] = useState(() => new URLSearchParams(window.location.search).get("landing") ?? "");
  const [there, setThere] = useState<Look | null>(null);
  useEffect(() => {
    let off = false, timer = 0;
    const began = Date.now();
    const done = (now: Look) => { setThere(now); window.close(); };   // where the browser lets a page close its window; else the words stay
    const ask = async () => {
      const now = landing ? await look(landing) : null;
      if (off) return;
      if (now === null) { open.to("/app/first-run"); return; }
      if (now?.taken) { done(now); return; }
      if (now && Date.now() - began >= (now.soon ? wait.soon : wait.else)) {
        if (!now.signed_in) { signIn(landing); return; }
        const to = await goOnHere(landing, false);
        if (off) return;
        if (to === "taken") { done(now); return; }
        if (to) { open.to(to); return; }
      }
      timer = window.setTimeout(() => void ask(), wait.every);
    };
    call();
    void ask();
    return () => { off = true; clearTimeout(timer); };
  }, [landing]);
  return there ? <GoesOnThere landing={landing} known={there} here={() => void onHere(landing)} /> : <Main><Loading what={W.loading} /></Main>;
}

/** Around every page: when another window goes on with what this one waited for, this one says so. The page stays behind it, unseen, with
 *  what was typed. */
export function OneWindow({ children }: { children: ReactNode }) {
  const over = useSyncExternalStore(another.watch, another.now);
  useEffect(() => watchTaken(), []);
  return <>{over && <GoesOnThere key={over} landing={over} here={() => void onHere(over)} />}<div className={over ? undefined : "contents"} hidden={!!over}>{children}</div></>;
}
