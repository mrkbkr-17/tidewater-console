import * as Menu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown, TriangleAlert } from "lucide-react";
import { useMemo, useState } from "react";
import { haystack, narrow, NoMatch, PAGE_ROWS, SearchBar, ShowMore } from "@/components/blocks/list-search";
import { FoldedFact } from "@/components/blocks/folded-fact";
import { Button } from "@/components/ui/button";
import { Folded } from "@/components/ui/folded";
import { SubHead } from "@/components/ui/heading";
import { pageDirection } from "@/lib/direction";
import { actionVariant, type Access, type AccessRow, type Action, type PageDoc, type PageRow } from "@/lib/plugins";

// "Who has access" (contract section 4, "Who has access"; first user: Tidewater S3's buckets): a detail page's
// `access`, drawn in place of its facts and buttons. Every level, Add and Remove is a plan the tool makes: nothing changes here.

/** With more rows than this the card has the search field. */
export const ACCESS_SEARCH_FROM = 10;
const NOUN = { one: "person, group or role", many: "people, groups or roles" };

/** The level a row has, in words. */
export function levelWords(r: AccessRow): string {
  if (!r.level) return "Other level";
  // The contract's own level word, sent without a list of levels, reads as it does in one.
  const said = r.levels?.find((l) => l.value === r.level)?.label ?? (r.level === "read-write" ? "Read/write" : r.level);
  return said.charAt(0).toUpperCase() + said.slice(1);
}

/** Who has access to one thing, with the buttons the tool sent for each row. A button only starts a plan: the page shows it, and nothing changes before the yes. */
export function AccessCard({ access: a, act, held, lost }: {
  access: Access; act: (a: Action) => void;
  /** The page is busy: its buttons wait. */
  held?: boolean;
  /** Part of the list could not be drawn (the page says so): an empty list is then not "nobody". */
  lost?: boolean;
}) {
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(PAGE_ROWS);
  const searching = a.rows.length > ACCESS_SEARCH_FROM;
  // The console's own list search, over the words a row shows.
  const doc = useMemo<PageDoc>(() => ({ kind: "list", title: a.title, noun: NOUN, search: { placeholder: "Search people, groups and roles" } }), [a.title]);
  const rows = useMemo(() => a.rows.map((r, i): PageRow => ({ key: String(i), title: r.name, status: levelWords(r), tone: "idle",
    line: r.about, details: r.details?.join("\n"), words: r.note })), [a.rows]);
  const hay = useMemo(() => rows.map(haystack), [rows]);
  const found = searching ? narrow(rows, hay, q, {}) : rows;
  // One name on several rows (a folder of its own, a second level): the controls' names then say which.
  const names = useMemo(() => {
    const n = new Map<string, number>();
    for (const r of a.rows) n.set(r.name, (n.get(r.name) || 0) + 1);
    return n;
  }, [a.rows]);
  const closed = a.public.state === "closed";
  return (
    <section aria-label={a.title} className="flex flex-col gap-4" data-testid="access-card">
      {!closed && <PublicLine access={a} />}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <SubHead className="text-[16px] font-semibold">{a.title}</SubHead>
          {a.sub && <p className="text-caption text-muted [overflow-wrap:anywhere]">{a.sub}</p>}
        </div>
        {a.add && <Button variant={actionVariant(a.add, "primary")} className="shrink-0" disabled={held} onClick={() => act(a.add!)}>{a.add.label}</Button>}
      </div>
      {closed && <PublicLine access={a} />}
      {a.rows.length === 0 ? !lost && (
        <p className="rounded-tile border border-dashed border-line px-4 py-6 text-center text-muted">{a.empty || "No one has been given access here yet."}</p>
      ) : (
        <div>
          {searching && (
            <div className="-mx-[18px]">
              <SearchBar doc={doc} q={q} setQ={(v) => { setQ(v); setLimit(PAGE_ROWS); }} picked={{}} pick={() => {}} clear={() => setQ("")} rows={rows} />
            </div>
          )}
          {searching && <p className="sr-only" role="status">{found.length} of {rows.length} shown</p>}
          {found.length === 0 ? <div className="-mx-[18px]"><NoMatch doc={doc} q={q} picked={{}} clear={() => setQ("")} /></div> : (
            <ul className="divide-y divide-line rounded-tile border border-line" aria-label={a.title}>
              {found.slice(0, limit).map((f) => {
                const r = a.rows[Number(f.key)];
                const twice = names.get(r.name)! > 1;
                return <Row key={f.key} r={r} who={twice && r.about ? `${r.name}, ${r.about}` : r.name} twice={twice} act={act} held={held} />;
              })}
            </ul>
          )}
          <ShowMore left={found.length - limit} press={() => setLimit(limit + PAGE_ROWS)} className="pt-3" />
        </div>
      )}
      {!!a.more?.items.length && (
        <div>
          <SubHead className="card-label mb-1.5">{a.more.title}</SubHead>
          <div className="divide-y divide-line rounded-tile border border-line">
            {a.more.items.map((m, i) => <FoldedFact key={i} f={{ label: m.title, value: m.text, fold: true }} />)}
          </div>
        </div>
      )}
    </section>
  );
}

/** Whether the public can reach it. Anything but "closed" stands out, and is the first thing on the card. */
function PublicLine({ access: { public: p } }: { access: Access }) {
  const more = !!p.details?.length && <Details name="Details about public access" lines={p.details} />;
  if (p.state === "closed") return <div><p className="break-words">{p.line}</p>{more}</div>;
  return (
    <div className="flex items-start gap-2 rounded-tile bg-warn-soft px-3 py-2.5" data-testid="access-public" data-state={p.state}>
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
      <div className="min-w-0"><p className="break-words font-medium">{p.line}</p>{more}</div>
    </div>
  );
}

/** A "Details" link that opens lines under it (AWS's full name). */
const Details = ({ name, lines }: { name: string; lines: string[] }) => (
  <Folded look="link" title="Details" label={name}>{lines.map((l, i) => <p key={i} className="mt-0.5 text-caption text-muted [overflow-wrap:anywhere]">{l}</p>)}</Folded>
);

/** One person or group with what they may do. `twice`: the same one stands on two rows, so the buttons' names say the level too. */
function Row({ r, who, twice, act, held }: { r: AccessRow; who: string; twice: boolean; act: (a: Action) => void; held?: boolean }) {
  // One person on two rows of the same place ("Keep both"): only the level tells the rows apart, so it is in the names.
  const named = twice ? `${who}, ${levelWords(r)}` : who;
  return (
    <li className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <div className="min-w-0 flex-1">
        <p className="font-semibold [overflow-wrap:anywhere]">{r.name}</p>
        <div className="flex flex-wrap items-baseline gap-x-2">
          {r.about && <span className="min-w-0 break-words text-caption text-muted">{r.about}</span>}
          {!!r.details?.length && <Details name={`Details for ${named}`} lines={r.details} />}
        </div>
        {r.note && <p className="mt-0.5 break-words text-caption text-muted">{r.note}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {r.level && r.levels?.length ? <LevelList r={r} who={who} act={act} held={held} />
          : <span className="text-[13px] font-medium">{levelWords(r)}</span>}
        {r.remove && <Button variant={actionVariant(r.remove, "default")} aria-label={`Remove ${named}`} disabled={held} onClick={() => act(r.remove!)}>Remove</Button>}
      </div>
    </li>
  );
}

/** The level as a list. It always shows the level the tool says they have: picking another opens its plan, and Cancel leaves it. */
function LevelList({ r, who, act, held }: { r: AccessRow; who: string; act: (a: Action) => void; held?: boolean }) {
  const words = levelWords(r);
  return (
    <Menu.Root dir={pageDirection()} modal={false}>
      <Menu.Trigger asChild>
        <Button aria-label={`Level for ${who}: ${words}`} disabled={held} className="min-w-[126px] justify-between">
          {words}<ChevronDown className="opacity-70" aria-hidden />
        </Button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={6} aria-label={`Level for ${who}`}
          className="z-50 min-w-[160px] max-w-[calc(100vw-24px)] rounded-card border border-line bg-panel p-1 shadow-[var(--shadow)]">
          <Menu.RadioGroup value={r.level || undefined} onValueChange={(v) => {
            const to = v === r.level ? undefined : r.levels?.find((l) => l.value === v)?.action;
            if (to) act(to);
          }}>
            {r.levels!.map((l) => (
              <Menu.RadioItem key={l.value} value={l.value} disabled={!l.action && l.value !== r.level}
                className="flex min-h-9 cursor-pointer items-center gap-2 rounded-control px-2 text-[13.5px] outline-none data-[disabled]:cursor-default data-[highlighted]:bg-panel-2 data-[disabled]:text-muted [@media(pointer:coarse)]:min-h-[44px]">
                <span className="grid size-4 place-items-center"><Menu.ItemIndicator><Check className="size-3.5 text-accent" aria-hidden /></Menu.ItemIndicator></span>
                {l.label}
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
