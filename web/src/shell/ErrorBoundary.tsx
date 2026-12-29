import { QueryClientContext } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import { Component, useContext, useEffect, useState, type ErrorInfo, type ReactNode } from "react";
import { Loading } from "@/components/blocks/page-head";
import { whoIsIn } from "@/lib/api";
import { CodeBusy, pageGivenUp } from "@/lib/page-code";
import { losesNothing, spendTry } from "@/lib/reload-once";
import { errorType } from "@/lib/bug-report";
import { Button } from "@/components/ui/button";
import { REPORT, useReportBug } from "./ReportBug";
import { ReloadButton } from "./ReloadButton";

/** A page's code that could not be loaded: the console was updated since this tab opened it (the old build's
 * files are gone), or the connection dropped while it loaded. Browsers word it differently. */
export function notLoaded(error: unknown): boolean {
  const e = error as { name?: unknown; message?: unknown } | null;
  const text = `${e && typeof e.name === "string" ? e.name : ""} ${e && typeof e.message === "string" ? e.message : ""}`;
  return /ChunkLoadError|dynamically imported module|Importing a module script failed|Unable to preload|error loading dynamically/i.test(text);
}

/** One part of a screen (a card on Home, the search box): when it cannot be drawn, its place says so and everything
 *  around it stays. Tried again whenever what is around it is drawn again, so it comes back by itself once the tool
 *  sends something usable. */
export class PartBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error("Part failed to draw", error, info.componentStack); }
  componentDidUpdate(prev: { children: ReactNode }) { if (prev.children !== this.props.children && this.state.failed) this.setState({ failed: false }); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

/** How long "Loading" stays after a reload was asked for: a browser that does not reload must not leave it there. */
const RELOADS_IN = 10_000;

/** A page whose code did not come: the window reloads once by itself when nothing is lost with it, else, and after that, `children`
 *  say so. The console is asked first who is signed in: away, or with nobody signed in, there is no reload. */
function ReloadOnce({ page, children }: { page: string; children: ReactNode }) {
  const qc = useContext(QueryClientContext);
  const [going, setGoing] = useState(true);
  useEffect(() => {
    let left = false, timer: ReturnType<typeof setTimeout> | undefined;
    const go = async () => {
      if (!losesNothing(qc)) return false;
      const there = typeof await whoIsIn() === "string";
      // Looked at again: the person may have opened or typed something meanwhile.
      if (left || !there || !losesNothing(qc) || !spendTry(page)) return false;
      window.location.reload();
      return true;
    };
    void go().then((reloads) => {
      if (left) return;
      if (reloads) timer = setTimeout(() => setGoing(false), RELOADS_IN);
      else setGoing(false);
    });
    return () => { left = true; clearTimeout(timer); };
  }, [page, qc]);
  return going ? <Loading what="the page" /> : children;
}

/** Beside Reload: a bug report that says which page failed, and how. Not there outside the console's frame. */
function ReportFailed({ said, type }: { said: string; type: string }) {
  const report = useReportBug();
  return report && <Button onClick={() => report({ said, type })} aria-haspopup="dialog">{REPORT}</Button>;
}

/** What a page that failed says: the console was updated or the connection dropped (`stale`), or something in it broke. */
const FAILED = {
  stale: { heading: "This page could not be loaded", line: "The console may have been updated since this tab opened, or the connection dropped. Reload to get the current version.", again: "Reload" },
  broken: { heading: "This page didn’t open", line: "Something went wrong in Tidewater. The other pages still work.", again: "Try again" },
};

/** One page failing to draw never takes the menu and the rest of the console with it. title: the page's name, as the top bar has it;
 *  it stays above the card. bare: around a page outside the console's frame (sign-in, the first setup), which would leave the window blank. */
export class PageBoundary extends Component<{ children: ReactNode; resetKey?: string; title?: string; bare?: boolean }, { failed: boolean; stale: boolean; busy: string; page: string | null; type: string }> {
  state = { failed: false, stale: false, busy: "", page: null, type: "" };
  static getDerivedStateFromError(error: unknown) { const stale = notLoaded(error); return { failed: true, stale, busy: error instanceof CodeBusy ? error.message : "", page: stale ? pageGivenUp(error) : null, type: errorType(error) }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error("Page failed to draw", error, info.componentStack); }
  componentDidUpdate(prev: { resetKey?: string }) { if (prev.resetKey !== this.props.resetKey && this.state.failed) this.setState({ failed: false, stale: false, busy: "", page: null }); }
  render() {
    if (this.state.failed) {
      const { heading, line, again } = this.state.busy ? { ...FAILED.stale, line: this.state.busy } : this.state.stale ? FAILED.stale : FAILED.broken;
      const { title } = this.props, Heading = title ? "h2" : "h1";
      const said = (
        <>
          {title && <h1 className="page-title mb-4 text-title [text-wrap:balance]">{title}</h1>}
          <div role="alert" className="flex max-w-[720px] gap-4 rounded-card border border-line bg-panel p-5 shadow-[var(--shadow)] sm:p-6">
            <TriangleAlert className="size-7 shrink-0 text-warn" strokeWidth={1.5} aria-hidden />
            <div className="min-w-0">
              <Heading className="text-[17px] font-semibold">{heading}</Heading>
              <p className="mt-1">{line}</p>
              <div className="mt-4 flex flex-wrap items-start gap-2"><ReloadButton label={again} variant="primary" /><ReportFailed said={heading} type={this.state.type} /></div>
            </div>
          </div>
        </>
      );
      const shown = this.state.page ? <ReloadOnce page={this.state.page}>{said}</ReloadOnce> : said;
      return this.props.bare ? <main className="p-6">{shown}</main> : shown;
    }
    return this.props.children;
  }
}
