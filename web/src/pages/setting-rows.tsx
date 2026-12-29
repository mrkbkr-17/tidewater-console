import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { NoData } from "@/components/blocks/no-data";
import { PageHead } from "@/components/blocks/page-head";
import { FormView, usePluginActions } from "@/components/blocks/plugin-kit";
import { ListCard } from "@/components/blocks/tiles";
import { ReadProblem, useFailure, Waiting } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { SubHead } from "@/components/ui/heading";
import { Said } from "@/components/ui/said";
import { Sheet } from "@/components/ui/sheet";
import { StatusPill } from "@/components/ui/status-pill";
import { ApiError, getJson } from "@/lib/api";
import { settingsPageShape, settingsRowsShape } from "@/lib/page-shape";
import { settingRowsApi, settingsPart, TONE, type SettingRow, type SettingRowsDoc, type SettingsPageDoc } from "@/lib/plugins";
import { useRegionRow } from "@/lib/region-place";

// A tool's settings where each change is a plan of its own (contract section 5, "Settings as rows"): a switch pressed shows
// what will change and asks, as every other change. The tool sends the rows and their words; nothing here knows what they mean.

const UNREADABLE = "The tool sent settings the console cannot read.";

function useRows<T>(plugin: string, part: string, shape: (v: unknown) => unknown, enabled = true) {
  const url = settingRowsApi(plugin, part);
  const read = async (again = false) => {
    const doc = shape(await getJson<unknown>(url + (again ? "?again=1" : "")));
    if (!doc) throw new ApiError(502, UNREADABLE);
    return doc as T;
  };
  // Under "plugins", so a change that is made reads it again (usePluginActions).
  const queryKey = ["plugins", plugin, "settings-rows", part];
  return { queryKey, read, q: useQuery({ queryKey, enabled, retry: false, queryFn: () => read() }) };
}

/** The page itself; asked for only where a tool says it sends one and it is known not to be `kind: "settings"` (PluginSettings.tsx). */
export const useSettingRows = (plugin: string, enabled: boolean) => useRows<SettingsPageDoc>(plugin, "page", settingsPageShape, enabled).q;

/** `bare`: under a tool's other settings, which have the page's title already. */
export function SettingRowsPage({ plugin, bare }: { plugin: string; bare?: boolean }) {
  const qc = useQueryClient();
  const actions = usePluginActions(plugin);
  const [params, setParams] = useSearchParams();
  const { q, queryKey, read } = useRows<SettingsPageDoc>(plugin, "page", settingsPageShape);
  const failure = useFailure("settings", q);
  const [checking, setChecking] = useState(false);
  const doc = q.data;
  // Only what the page itself opens: an address with another word shows the page.
  const show = params.get("show"), inner = !!show && !!doc?.settings.some((s) => s.open && settingsPart(s.open) === show);
  const go = (part: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (part) n.set("show", part); else n.delete("show"); return n; });
  // A value to type first: the small window goes while its plan is on the screen, and comes back when the tool says what is wrong with it.
  const [ask, setAsk] = useState<{ row: SettingRow; typed?: Record<string, unknown> } | null>(null);
  const wrongValue = !!ask?.typed && Object.keys(actions.problems).length > 0;
  const press = (s: SettingRow) => (s.ask ? setAsk({ row: s }) : actions.run({ key: s.key, label: s.button!.label, plan: s.button!.plan }));
  const send = (fields: Record<string, unknown>) => {
    const plan = ask!.row.button!.plan, fixed = plan.fields && typeof plan.fields === "object" ? plan.fields : {};
    setAsk({ row: ask!.row, typed: fields });
    void actions.planFor(ask!.row.ask!.title, { ...plan, fields: { ...fixed, ...fields } });
  };
  const small = ask && (
    <Sheet open={!ask.typed || wrongValue} onOpenChange={(o) => !o && setAsk(null)} title={ask.row.ask!.title}>
      {ask.row.ask!.line && <p className="mb-3 text-muted"><Said text={ask.row.ask!.line} /></p>}
      <FormView onCancel={() => setAsk(null)} onSubmit={send} busy={actions.planning} problems={ask.typed ? actions.problems : undefined} refused={ask.typed ? actions.refused : 0}
        doc={{ kind: "form", title: ask.row.ask!.title, submit: { label: ask.row.ask!.button || "Save", plan: {} },
          fields: [{ key: ask.row.ask!.field.key, label: ask.row.ask!.field.label, kind: "text", required: true, default: String(ask.typed?.[ask.row.ask!.field.key] ?? ask.row.ask!.field.value ?? "") }] }} />
    </Sheet>
  );
  const checkAgain = async () => {
    setChecking(true);
    try { qc.setQueryData(queryKey, await read(true)); } catch { await q.refetch(); } finally { setChecking(false); }
  };
  useRegionRow(!!doc);
  if (!doc) return failure ? <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} /> : <Waiting what="the settings" />;
  if (inner) return <><SettingRows plugin={plugin} part={show} title={doc.title} back={() => go(null)} press={press} />{actions.panel}</>;
  const pill = doc.pill && <StatusPill tone={TONE[doc.pill.tone]}>{doc.pill.text}</StatusPill>;
  // A row that names no card of the page still shows, in one of its own.
  const loose = doc.settings.filter((s) => !doc.parts.some((p) => p.key === s.part));
  const cards = [...doc.parts.map((p) => ({ ...p, rows: doc.settings.filter((s) => s.part === p.key) })),
    ...[...new Set(loose.map((s) => s.card || ""))].sort((a, b) => Number(!a) - Number(!b))
      .map((card) => ({ key: `card ${card}`, title: card || "More", line: undefined, rows: loose.filter((s) => (s.card || "") === card) }))].filter((c) => c.rows.length);
  return (
    <div className="flex flex-col gap-5" data-testid="tool-settings">
      {bare ? <div className="flex flex-wrap items-center gap-3"><SubHead className="font-semibold">{doc.title}</SubHead>{pill}</div>
        : <PageHead title={doc.title} pills={false} extra={pill} sub={doc.line && <Said text={doc.line} />} />}
      {!!failure && <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} />}
      {doc.wrong && (
        <div className="flex flex-col items-start gap-3 rounded-card border border-crit/40 bg-crit-soft px-[18px] py-3">
          <div role="alert" className="text-crit"><p className="font-medium">{doc.wrong.title}</p>{doc.wrong.line && <p className="text-[13px]"><Said text={doc.wrong.line} /></p>}</div>
          {doc.wrong.button && <Button variant="primary" disabled={checking} onClick={() => void checkAgain()}>{checking ? "Checking…" : doc.wrong.button}</Button>}
        </div>
      )}
      {!cards.length && <NoData box why={doc.empty?.title || "There is nothing to set here."} next={doc.empty?.line ?? null} />}
      {cards.map((c) => (
        <ListCard key={c.key} title={c.title}>
          <ul aria-label={c.title}>{c.rows.map((s) => <Row key={s.key} s={s} press={press} open={go} />)}</ul>
          {c.line && <p className="border-t border-line px-[18px] py-3 text-caption text-muted"><Said text={c.line} /></p>}
        </ListCard>
      ))}
      {doc.not_yet && <p className="text-caption text-muted"><Said text={doc.not_yet} /></p>}
      {small}
      {actions.panel}
    </div>
  );
}

/** What a row opens: the same rows, in the page's place. */
function SettingRows({ plugin, part, title, back, press }: { plugin: string; part: string; title: string; back: () => void; press: (s: SettingRow) => void }) {
  const { q } = useRows<SettingRowsDoc>(plugin, part, settingsRowsShape);
  const failure = useFailure("settings", q);
  const doc = q.data;
  return (
    <div className="flex flex-col gap-5" data-testid="setting-rows">
      <button type="button" onClick={back} className="touch-44 inline-flex items-center gap-1 self-start font-medium text-accent hover:underline">
        <ChevronLeft className="rtl:-scale-x-100 size-4" aria-hidden />Back to {title}
      </button>
      {!!failure && <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} />}
      {!doc && !failure && <Waiting what="the settings" />}
      {doc && <>
        <PageHead title={doc.title} pills={false} sub={doc.line && <Said text={doc.line} />} />
        {doc.rows.length === 0 ? <NoData box why="There is nothing to set here." next={null} /> : (
          <ListCard title={doc.on !== undefined && doc.total !== undefined ? `${doc.on} of ${doc.total} are on` : doc.title}>
            <ul aria-label={doc.title}>{doc.rows.map((s) => <Row key={s.key} s={s} press={press} />)}</ul>
            {doc.note && <p className="border-t border-line px-[18px] py-3 text-caption text-muted"><Said text={doc.note} /></p>}
          </ListCard>
        )}
      </>}
    </div>
  );
}

function Row({ s, press, open }: { s: SettingRow; press: (s: SettingRow) => void; open?: (part: string) => void }) {
  const part = s.open && settingsPart(s.open);
  // Its sentence may start with it ("On. A sign-in ..."): then it is not said twice.
  const state = !s.display && typeof s.value === "boolean" && !/^(on|off)\b/i.test(s.line || "") ? (s.value ? "On" : "Off") : null;
  const held = s.button?.not_now, why = held || s.why;
  return (
    <li data-setting={s.key} className="flex items-center justify-between gap-3 border-t border-line px-[18px] py-3 max-sm:flex-col max-sm:items-stretch">
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{s.label}</span>{state && <StatusPill tone={s.value ? "ok" : "muted"}>{state}</StatusPill>}</div>
        {(s.about || s.line) && <p className="text-caption text-muted">{[s.about, s.line].filter(Boolean).map((x, i) => <span key={i}>{i > 0 && " · "}<Said text={x} /></span>)}</p>}
        {why && <p className="mt-0.5 text-caption text-muted" id={`why-${s.key}`}><Said text={why} /></p>}
      </div>
      {s.display && <span className="ms-auto max-w-[60%] text-end font-medium [overflow-wrap:anywhere] max-sm:ms-0 max-sm:max-w-none max-sm:text-start" data-testid="setting-value"><Said text={s.display} /></span>}
      {part && open ? <Button className="shrink-0" aria-label={`Open: ${s.label}`} onClick={() => open(part)}>Open</Button>
        : s.button && <Button className="shrink-0" disabled={!!held} aria-label={`${s.button.label}: ${s.label}`} aria-describedby={why ? `why-${s.key}` : undefined} onClick={() => press(s)}>{s.button.label}</Button>}
    </li>
  );
}
