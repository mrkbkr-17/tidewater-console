import { Bug, Ellipsis, EyeOff, ExternalLink } from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { OutLink } from "@/components/ui/out-link";
import { OPERATE_PLACE } from "@/lib/menu-places";
import { canKeep, onStored } from "@/lib/stored";
import { cn } from "@/lib/utils";
import { isHere } from "./NavLinkItem";
import { HIDDEN_KEY, hiddenAgents, saveHiddenAgents, type AgentRow, type NavSection, type OtherScreen } from "./nav";
import { REPORT, useReportBug } from "./ReportBug";
import { UserCard } from "./UserCard";
import { SAMPLE } from "./sample-words";
import { MENU_WIDTH } from "./menu-width";
import { useToast } from "./toast";
import { Sheet } from "@/components/ui/sheet";

/** Before /api/v1/me answers, the title the server already set (the same setting) stands in. */
const served = typeof document !== "undefined" ? document.title : "";   // read once: Shell puts the page's name in front later
const fallbackName = () => served || "Tidewater";

const base = "touch-44 flex min-h-[34px] w-full shrink-0 items-center gap-2.5 rounded-control px-2.5 py-1 text-[13.5px]";
// A long name wraps to a second line and is cut after that; the full name is the title.
const label = "line-clamp-2 min-w-0 leading-snug [overflow-wrap:anywhere]";
// The page being shown: a soft accent fill, not a solid glowing pill.
const on = "bg-accent-soft font-medium text-accent";
const off = "text-fg hover:bg-panel-2";
const heading = "px-2.5 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted";

/** The section the page being shown belongs to. */
export function sectionHere(sections: NavSection[], pathname: string, search: string) {
  return sections.find((s) => s.tabs.some((t) => isHere(t.to, pathname, search)) || (!!s.own && isHere(s.own, pathname, search)));
}

/** Scrolls `list` just far enough that the entry of the page being shown is in it, and nothing else on the screen. */
function showHere(list: HTMLElement | null) {
  const entry = list?.querySelector("[aria-current=page]");
  if (!list || !entry) return;
  const box = list.getBoundingClientRect(), at = entry.getBoundingClientRect();
  if (at.top < box.top) list.scrollTop -= box.top - at.top + 8;
  else if (at.bottom > box.bottom) list.scrollTop += at.bottom - box.bottom + 8;
}

const DOT: Record<AgentRow["dot"], string> = { failed: "bg-crit", held: "bg-warn", fine: "bg-ok", off: "bg-muted" };

/**
 * The menu: Home, one entry per tool, Operate, then Agents with a status dot each (console team),
 * then Other screens (a buyer setting). Each entry opens its first tab; the section's other pages are tabs on the page.
 * On a phone the entries are the bottom tab bar instead (`TabBar`).
 */
export function Sidebar({ sections, product, sample, agents = [], other = [] }: {
  sections: NavSection[]; product?: string; sample?: boolean; agents?: AgentRow[]; other?: OtherScreen[];
}) {
  const name = product || fallbackName();
  const loc = useLocation();
  const here = sectionHere(sections, loc.pathname, loc.search);
  // With many tools the menu is longer than the window. When the page changes, or its entry comes or is moved by
  // tools that came after it (Settings stands below them), it is scrolled into sight; at no other time, so nobody who scrolls the menu is pulled back.
  const list = useRef<HTMLDivElement>(null);
  const report = useReportBug();
  const entry = here?.key || agents.find((a) => isHere(a.to, loc.pathname, loc.search))?.key;
  useEffect(() => showHere(list.current), [entry, sections.length]);
  return (
    <aside className={cn("side-menu no-print z-30 hidden border-e border-line bg-[var(--glass)] md:fixed md:inset-y-0 md:start-0 md:flex md:flex-col", MENU_WIDTH)}>
      <div className="flex h-[60px] items-center gap-2.5 px-4">
        <span className="grid size-8 shrink-0 place-items-center" data-testid="brand-logo">
          <img src="/app/brand/tidewater-icon-light.svg" alt="" width={30} height={30} className="brand-light size-[30px]" />
          <img src="/app/brand/tidewater-icon-dark.svg" alt="" width={30} height={30} className="brand-dark size-[30px]" />
        </span>
        <div className="min-w-0 leading-tight">
          <div className="truncate font-semibold">{name}</div>
          {/* A sample console says so beside the product name, so its menu is never taken for the real one's. */}
          <div className="truncate text-caption text-muted">Console{sample && <span data-testid="menu-sample" className="font-semibold text-info"> · {SAMPLE.short}</span>}</div>
        </div>
      </div>
      <div ref={list} className="side-menu-list min-h-0 flex-1 scroll-py-2 overflow-y-auto px-3 py-2">
        <nav aria-label="Main" className="flex flex-col gap-0.5">
          {sections.map((s) => {
            const first = s.tabs[0];
            const Icon = s.icon;
            const active = here?.key === s.key;
            const inner = (
              <>
                <Icon className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
                {/* Under the name, not beside it: at the menu's normal width the two do not fit on one line, and the name broke mid-word. */}
                <span className="min-w-0">
                  <span className={label} title={s.label}>{s.label}</span>
                  {s.off && <span className="block text-[11px] font-normal leading-snug text-muted">{s.off}</span>}
                </span>
                {s.count ? <span className="ms-auto shrink-0 rounded-full bg-crit-deep px-1.5 text-[11px] font-semibold text-on-accent" aria-label={`${s.count} waiting`}>{s.count}</span> : null}
              </>
            );
            const link = <Link key={s.key} to={first.to} aria-current={active ? "page" : undefined} className={cn(base, active ? on : off)}>{inner}</Link>;
            return s.heading ? <Fragment key={s.key}><div className={heading} aria-hidden>{s.heading}</div>{link}</Fragment> : link;
          })}
          {/* Right under Settings, the last entry. It opens a card and leaves the page where it is. */}
          {report && (
            <button type="button" onClick={() => report()} aria-haspopup="dialog" className={cn(base, off, "text-start")}>
              <Bug className="size-4 shrink-0" strokeWidth={1.5} aria-hidden /><span className={label}>{REPORT}</span>
            </button>
          )}
        </nav>
        <AgentRows rows={agents} />
        {other.length > 0 && (
          <>
            <div className={heading} aria-hidden>Other screens</div>
            <nav aria-label="Other screens" className="flex flex-col gap-0.5">
              {other.map((o) => (
                <OutLink key={o.url + o.label} href={o.url} className={cn(base, off, "min-h-[30px] text-[13px]")}>
                  <span className={label} title={o.label}>{o.label}</span>
                  <ExternalLink className="ms-auto size-3.5 shrink-0 text-muted" aria-label="opens in a new tab" />
                </OutLink>
              ))}
            </nav>
          </>
        )}
      </div>
      <div className="p-3 [@media(pointer:coarse)]:px-2"><UserCard /></div>
    </aside>
  );
}

/** Agents under the main entries: a dot each (red failed, amber held, green fine), Hide from menu with an Undo toast. */
function AgentRows({ rows }: { rows: AgentRow[] }) {
  const loc = useLocation();
  const toast = useToast();
  const [hidden, setHidden] = useState<string[]>(hiddenAgents);
  useEffect(() => onStored(HIDDEN_KEY, () => setHidden(hiddenAgents())), []);
  if (!rows.length) return null;
  // Read the hidden list as it is stored now before changing it, so a hide or Undo in two tabs keeps both changes.
  // A browser that will not store (storage off or full) keeps the list in this tab's state instead.
  const latest = (): string[] => (canKeep() ? hiddenAgents() : hidden);
  const set = (change: (keys: string[]) => string[]) => {
    const next = [...new Set(change(latest()))];
    saveHiddenAgents(next);
    setHidden(next);
  };
  const shown = rows.filter((r) => !hidden.includes(r.key));
  const hiddenHere = rows.length - shown.length;
  const hide = (r: AgentRow) => {
    set((keys) => (keys.includes(r.key) ? keys : [...keys, r.key]));
    toast(`${r.label} is hidden from the menu. ${OPERATE_PLACE} still lists it.`, "ok",
      { undo: () => set((keys) => keys.filter((k) => k !== r.key)) });
  };
  return (
    <>
      {!shown.length || !shown[0].heading ? <div className={heading} aria-hidden>Agents</div> : null}
      <nav aria-label="Agents" className="flex flex-col gap-0.5">
        {shown.map((r, i) => {
          const active = isHere(r.to, loc.pathname, loc.search);
          // A heading where the tool's heading changes, like the menu: "AWS agents", "Queue agents".
          const title = r.heading && r.heading !== shown[i - 1]?.heading ? `${r.heading} agents` : null;
          return (
            <Fragment key={r.key}>
            {title ? <div className={heading} aria-hidden>{title}</div> : null}
            {/* A finger has no hover: on a touch screen the eye is always in sight, with room of its own beside the name. */}
            <div className="group relative">
              <Link to={r.to} title={`${r.label}: ${r.words}`} aria-current={active ? "page" : undefined} className={cn(base, "min-h-[30px] pe-8 text-[13px] [@media(pointer:coarse)]:pe-11", active ? on : off)}>
                <span className={cn("size-[7px] shrink-0 rounded-full", DOT[r.dot])} role="img" aria-label={r.words} data-dot={r.dot} />
                <span className={label}>{r.label}</span>
              </Link>
              <button type="button" onClick={() => hide(r)} aria-label={`Hide ${r.label} from menu`} title="Hide from menu"
                className="absolute end-1 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-[6px] text-muted opacity-0 hover:bg-panel-2 hover:text-fg focus:opacity-100 group-hover:opacity-100 [@media(pointer:coarse)]:end-0 [@media(pointer:coarse)]:opacity-100 [@media(hover:none)]:opacity-100">
                <EyeOff className="size-3.5" aria-hidden />
              </button>
            </div>
            </Fragment>
          );
        })}
        {hiddenHere > 0 && (
          <button type="button" onClick={() => set((keys) => keys.filter((k) => !rows.some((r) => r.key === k)))}
            className="px-2.5 py-1 text-start text-caption text-muted hover:text-fg">
            Show {hiddenHere} hidden
          </button>
        )}
      </nav>
    </>
  );
}

/** More opens at the entry of the page being shown (drawn once each time it opens). */
const intoSight = (a: HTMLAnchorElement | null) => a?.scrollIntoView?.({ block: "nearest" });

/** Entries the phone's tab bar holds; with more, the last place is More, which opens the rest. */
export const BAR_MAX = 6;

/** On a phone: the menu entries as a bottom tab bar (the menu is hidden there). Past six they would be too narrow to
 *  read or tap, so the first five stay and More opens the others in a pop-up card. */
export function TabBar({ sections }: { sections: NavSection[] }) {
  const loc = useLocation();
  const here = sectionHere(sections, loc.pathname, loc.search);
  const [more, setMore] = useState(false);
  if (!sections.length) return null;
  const shown = sections.length > BAR_MAX ? sections.slice(0, BAR_MAX - 1) : sections;
  const rest = sections.slice(shown.length);
  // The heading over the first entry in More may have been drawn over one that stayed in the bar.
  const headed = sections.slice(0, shown.length).reduce<string | undefined>((h, s) => s.heading || h, undefined);
  const inRest = rest.some((s) => s.key === here?.key);
  const waiting = rest.reduce((n, s) => n + (s.count || 0), 0);
  const cls = (active: boolean) => cn("touch-44 relative flex h-[60px] min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[11px] focus-visible:-outline-offset-2",
    active ? "font-medium text-accent" : "text-muted");
  const inner = (Icon: NavSection["icon"], label: string, active: boolean, count?: number, offWords?: string) => (
    <>
      <span className={cn("grid h-[26px] w-[44px] max-w-full place-items-center rounded-full", active && "bg-accent-soft")}>
        <Icon className="size-[18px]" strokeWidth={1.6} aria-hidden />
      </span>
      <span className="max-w-full truncate px-0.5">{label}{offWords && <span className="sr-only">, {offWords}</span>}</span>
      {/* No room for the words here: a grey dot on the icon; Home and the tool's settings say it in full. */}
      {offWords && !count && <span aria-hidden title={offWords} data-testid="bar-off" className="absolute end-[calc(50%-16px)] top-2 size-[8px] rounded-full bg-muted ring-2 ring-panel" />}
      {count ? <span className="absolute end-[calc(50%-22px)] top-1.5 min-w-[16px] rounded-full bg-crit-deep px-1 text-center text-[10px] font-semibold leading-4 text-on-accent"
        aria-label={`${count} waiting`}>{count}</span> : null}
    </>
  );
  return (
    <nav aria-label="Sections"
      className="no-print fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-panel pb-[env(safe-area-inset-bottom)] md:hidden">
      {shown.map((s) => {
        const active = here?.key === s.key;
        return <Link key={s.key} to={s.tabs[0].to} aria-current={active ? "page" : undefined} className={cls(active)}>{inner(s.icon, s.label, active, s.count, s.off)}</Link>;
      })}
      {rest.length > 0 && (
        <>
          <button type="button" aria-haspopup="dialog" aria-expanded={more} onClick={() => setMore(true)} className={cls(inRest)}>
            {inner(Ellipsis, "More", inRest, waiting)}
          </button>
          <Sheet open={more} onOpenChange={setMore} title="More">
            <nav aria-label="More sections" className="flex flex-col gap-0.5">
              {rest.map((s, i) => {
                const title = s.heading || (i === 0 ? headed : undefined);
                const active = here?.key === s.key;
                const Icon = s.icon;
                return (
                  <Fragment key={s.key}>
                  {title && <div className={heading} aria-hidden>{title}</div>}
                  <Link ref={active ? intoSight : undefined} to={s.tabs[0].to} aria-current={active ? "page" : undefined} onClick={() => setMore(false)}
                    className={cn("touch-44 flex min-h-[44px] items-center gap-2.5 rounded-control px-2.5 py-2", active ? on : off)}>
                    <Icon className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
                    <span className="min-w-0 [overflow-wrap:anywhere]">{s.label}</span>
                    {s.off && <span className="ms-auto text-caption font-normal text-muted">{s.off}</span>}
                    {s.count ? <span className="ms-auto rounded-full bg-crit-deep px-1.5 text-[11px] font-semibold text-on-accent" aria-label={`${s.count} waiting`}>{s.count}</span> : null}
                  </Link>
                  </Fragment>
                );
              })}
            </nav>
          </Sheet>
        </>
      )}
    </nav>
  );
}

/** The section's pages as tabs above the page, when it has more than one. Old addresses open their tab. Tabs that do
 *  not fit go on a next line, so every one is in sight. */
export function SectionTabs({ sections }: { sections: NavSection[] }) {
  const loc = useLocation();
  const here = sectionHere(sections, loc.pathname, loc.search);
  // The tool's setup is no tab of it.
  if (!here || here.tabs.length < 2 || !here.tabs.some((t) => isHere(t.to, loc.pathname, loc.search))) return null;
  return (
    <nav aria-label={here.label} className="no-print mx-auto max-w-[1320px] px-4 pt-4 md:px-6">
      <div className="inline-flex max-w-full flex-wrap gap-0.5 rounded-control bg-panel-2 p-0.5">
        {here.tabs.map((t) => {
          const active = isHere(t.to, loc.pathname, loc.search);
          // A tab is as wide as its name; a name wider than the whole row wraps inside its tab.
          const cls = cn("touch-44 inline-flex min-h-[30px] max-w-full items-center gap-1.5 rounded-[7px] px-3 py-1 text-[13px] font-medium leading-snug",
            active ? "bg-panel text-fg shadow-[var(--shadow)]" : "text-muted hover:text-fg");
          const inner = <><span className="min-w-0 [overflow-wrap:anywhere]">{t.label}</span>{t.count ? <span className="font-mono text-[11.5px] text-crit" aria-label={`${t.count} waiting`}>{t.count}</span> : null}</>;
          return <Link key={t.key} to={t.to} aria-current={active ? "page" : undefined} className={cls}>{inner}</Link>;
        })}
      </div>
    </nav>
  );
}
