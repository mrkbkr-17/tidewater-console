import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { inputClass } from "@/components/blocks/form-kit";
import { PageHead, Problem } from "@/components/blocks/page-head";
import { DetailLoader, usePluginActions } from "@/components/blocks/plugin-kit";
import { ListCard } from "@/components/blocks/tiles";
import { ReadProblem, useFailure, Waiting } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { ListPages } from "@/components/ui/list-pages";
import { Said } from "@/components/ui/said";
import { Sheet } from "@/components/ui/sheet";
import { StatusPill } from "@/components/ui/status-pill";
import { useOnce } from "@/lib/once";
import { TONE_DOT as DOT, TONE, type PluginTone } from "@/lib/plugins";
import { readSettingsPage, settingsPageKey, useSettingsPage, type SentButton, type SentList, type SentNote } from "@/lib/settings-page";
import { fmt } from "@/lib/numbers";
import { cn } from "@/lib/utils";

// A settings page the tool sends itself (contract section 5). Every press that changes something is a plan first, in the same card
// as on the tool's tabs; the list is searched and paged by the tool, so it may hold thousands.

const TITLES: Record<string, string> = { connection: "AWS connection", settings: "Settings", apps: "Your apps", stored: "Stored prompts and answers" };
/** The search box is there from this many on, and while something is searched for. */
const SEARCH_FROM = 9;
const TYPED_MS = 250;

/** One line of a card: a name, what it means, and its button at the right (under it on a phone). `why`: why the button is grey. */
function Row({ title, line, why, tone, children }: { title: string; line?: string; why?: string; tone?: PluginTone; children?: ReactNode }) {
  return (
    <li className="flex flex-col gap-2 border-t border-line px-[18px] py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="flex min-w-0 gap-2.5">
        {tone && <span className={cn("mt-[7px] size-2 shrink-0 rounded-full", DOT[tone])} aria-hidden />}
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <div className="font-medium">{title}</div>
          {line && <div className="text-caption text-muted"><Said text={line} /></div>}
          {why && <div className="text-caption text-warn">{why}</div>}
        </div>
      </div>
      {children}
    </li>
  );
}

function Nothing({ n, press }: { n: SentNote; press?: ReactNode }) {
  return (
    <div className="mx-[18px] mb-4 rounded-tile border border-dashed border-line px-4 py-6 text-center">
      <p className="font-medium">{n.title}</p>
      {n.line && <p className="mt-1 text-caption text-muted"><Said text={n.line} /></p>}
      {press && <div className="mt-3">{press}</div>}
    </div>
  );
}

/** `embedded`: under the tool's other settings, so with no page title of its own. `after`: what the console adds at the foot. */
export function SentSettingsPage({ plugin, example, embedded, after }: { plugin: string; example?: string; embedded?: boolean; after?: ReactNode }) {
  const [q, setQ] = useState(""), [typed, setTyped] = useState(""), [page, setPage] = useState(1);
  const [open, setOpen] = useState<{ source: string; title: string } | null>(null);
  const [reading, setReading] = useState(false), [notRead, setNotRead] = useState<unknown>(null);
  const asked = { q, page, example };
  const read = useSettingsPage(plugin, asked, true);
  const failure = useFailure(`settings-page ${plugin}`, read);
  const actions = usePluginActions(plugin);
  const qc = useQueryClient();
  const once = useOnce();
  useEffect(() => {
    if (typed === q) return;
    const t = setTimeout(() => { setQ(typed); setPage(1); }, TYPED_MS);
    return () => clearTimeout(t);
  }, [typed, q]);

  const again = () => once(async () => {
    setReading(true); setNotRead(null);
    try {
      const now = await readSettingsPage(plugin, asked, true);
      await qc.cancelQueries({ queryKey: settingsPageKey(plugin, asked), exact: true });
      qc.setQueryData(settingsPageKey(plugin, asked), now);
    } catch (e) { setNotRead(e); } finally { setReading(false); }
  }, "again");
  const press = (b?: SentButton, name?: string, primary?: boolean) => b && (
    <Button size="sm" className={cn("shrink-0 self-start", !primary && "sm:self-center")} variant={b.warn ? "danger" : primary ? "primary" : "default"} disabled={!!b.not_now || (!!b.source && reading)} title={b.not_now}
      aria-label={name ? `${b.label}: ${name}` : undefined} onClick={() => (b.source ? void again() : actions.run(b))}>{b.source && reading ? "Checking…" : b.label}</Button>
  );

  const doc = read.data;
  if (!doc) return failure ? <ReadProblem error={failure} again={read.refetch} asking={read.isFetching} /> : <Waiting what="the settings" />;
  const title = (key: string) => doc.titles[key] || TITLES[key];
  return (
    <div className="flex flex-col gap-5" data-testid="sent-settings" data-unread={failure ? "" : undefined}>
      {!embedded && <PageHead title={doc.title || "Settings"} pills={false} sub={<Said text={doc.line} />}
        extra={doc.pill && <StatusPill tone={TONE[doc.pill.tone]}>{doc.pill.text}</StatusPill>} />}
      {!!failure && <ReadProblem error={failure} again={read.refetch} asking={read.isFetching} />}
      {!!notRead && <Problem error={notRead} />}
      {doc.wrong && (
        <div role="alert" className="flex flex-col items-start gap-2 rounded-card border border-crit/40 bg-crit-soft px-[18px] py-3">
          <b className="font-medium text-crit">{doc.wrong.title}</b>
          {doc.wrong.line && <p><Said text={doc.wrong.line} /></p>}
          {press(doc.wrong.button, undefined, true)}
        </div>
      )}
      {doc.empty && <ListCard title={title("connection")}><Nothing n={doc.empty} press={press(doc.empty.button, undefined, true)} /></ListCard>}
      {doc.connection.length > 0 && (
        <ListCard title={title("connection")}>
          <dl className="border-t border-line px-[18px] py-1.5">
            {doc.connection.map((c) => (
              <div key={c.label} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-1.5"><dt className="text-muted">{c.label}</dt><dd className="[overflow-wrap:anywhere]">{c.value}</dd></div>
            ))}
          </dl>
        </ListCard>
      )}
      {doc.settings.length > 0 && (
        <ListCard title={title("settings")}>
          <ul>{doc.settings.map((s) => <Row key={s.key} title={s.label} line={s.line} why={s.why === doc.wrong?.title ? undefined : s.why}>{press(s.button, s.label)}</Row>)}</ul>
        </ListCard>
      )}
      {doc.apps && <Listed title={title("apps")} list={doc.apps} typed={typed} setTyped={setTyped} go={setPage} open={setOpen} press={press} busy={read.isPlaceholderData} />}
      {doc.stored && (
        <ListCard title={title("stored")}>
          {doc.stored.rows.length > 0 && <ul>{doc.stored.rows.map((r) => <Row key={r.key} title={r.title} line={r.line} tone={r.tone}>{press(r.button, r.title)}</Row>)}</ul>}
          {!doc.stored.rows.length && doc.stored.empty && <Nothing n={doc.stored.empty} />}
        </ListCard>
      )}
      {after}
      {doc.not_yet && <p className="text-caption text-muted">{doc.not_yet}</p>}
      <Sheet open={!!open} onOpenChange={(o) => !o && setOpen(null)} title={open?.title || ""}>
        {open && <DetailLoader plugin={plugin} source={open.source} run={(a, f) => { setOpen(null); actions.run(a, f); }} back={() => setOpen(null)} to="the settings" />}
      </Sheet>
      {actions.panel}
    </div>
  );
}

function Listed({ title, list, typed, setTyped, go, open, press, busy }: {
  title: string; list: SentList; typed: string; setTyped: (v: string) => void; go: (page: number) => void;
  open: (o: { source: string; title: string }) => void; press: (b?: SentButton, name?: string) => ReactNode; busy: boolean;
}) {
  const searching = (list.total ?? list.rows.length) >= SEARCH_FROM || !!typed || !!list.q;
  const found = list.matched ?? list.rows.length;
  return (
    <ListCard title={title} sub={list.line} right={press(list.button)}>
      {searching && (
        <div className="px-[18px] pb-3">
          <input type="search" value={typed} maxLength={200} onChange={(e) => setTyped(e.target.value)} placeholder="Search by name" aria-label={`Search ${title.toLowerCase()}`} className={inputClass(false)} />
        </div>
      )}
      {list.note && <p className="px-[18px] pb-3 text-caption text-warn"><Said text={list.note} /></p>}
      {!list.rows.length && <Nothing n={list.empty || { title: "Nothing here yet" }} />}
      {list.rows.length > 0 && (
        <ul aria-busy={busy || undefined}>
          {list.rows.map((r) => (
            <Row key={r.key} title={r.title} line={[r.line, r.region].filter(Boolean).join(" · ")}>
              {r.open ? <Button size="sm" className="shrink-0 self-start sm:self-center" aria-label={`Open ${r.title}`} onClick={() => open({ source: r.open!, title: r.title })}>Open</Button> : press(r.button, r.title)}
            </Row>
          ))}
        </ul>
      )}
      {list.rows.length > 0 && searching && (
        <ListPages words={`Showing ${fmt(list.rows.length)} of ${fmt(found)}${list.pages > 1 ? `, page ${fmt(list.page)} of ${fmt(list.pages)}` : ""}`} says="polite" size="text-caption" className="gap-2 border-t border-line px-[18px] py-3"
          one={list.pages <= 1} previous={list.page > 1 ? () => go(list.page - 1) : undefined} next={list.page < list.pages ? () => go(list.page + 1) : undefined} />
      )}
    </ListCard>
  );
}
