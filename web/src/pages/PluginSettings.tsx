// A tool's settings in the console: the page the tool sends itself where it sends one, else a form made from the settings it describes.
import * as Dialog from "@radix-ui/react-dialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SlidersHorizontal } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { DraftNote } from "@/components/blocks/draft-note";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ChecksCard } from "@/components/blocks/dashboard";
import { NeedsLook } from "@/components/blocks/form-kit";
import { FieldInput } from "@/components/blocks/plugin-kit";
import { NotHere, notHere } from "@/components/blocks/not-here";
import { NoData } from "@/components/blocks/no-data";
import { Loading, PageHead, Problem } from "@/components/blocks/page-head";
import { SentSettingsPage } from "@/components/blocks/settings-page";
import { ReadProblem, TryAgain, useFailure, Waiting } from "@/components/blocks/tool-read";
import { ListCard, Table } from "@/components/blocks/tiles";
import { Button } from "@/components/ui/button";
import { Whole } from "@/components/ui/said";
import { Sheet } from "@/components/ui/sheet";
import { StatusPill } from "@/components/ui/status-pill";
import { ApiError, getJson, putJson } from "@/lib/api";
import { LOST_SAVE, lostWords, NOT_SAVED, unsure, useLostSave } from "@/lib/lost";
import { refusedTool, settingsApi, usePlugins, type FieldDef, type SettingField, type SettingsDoc, type SettingsSection } from "@/lib/plugins";
import { useRegionRow } from "@/lib/region-place";
import { FAILED_POLL } from "@/lib/busy";
import { shown } from "@/lib/setting-value";
import { NOT_A_NUMBER, readTyped } from "@/lib/numbers";
import { carryOver, forgetDraft, keptDraft, MOVED_WORDS, same, useDraft, useHere } from "@/lib/drafts";
import { focusWrong } from "@/lib/focus";
import { useOnce } from "@/lib/once";
import { refusalRest } from "@/lib/refusal";
import { isTeam, useMe } from "@/lib/queries";
import { useSettingsPage } from "@/lib/settings-page";
import { sendTabEvent } from "@/lib/tabs";
import { fillOf, type Fill } from "@/lib/busy-hours";
import { SettingRowsPage, useSettingRows } from "@/pages/setting-rows";
import { connectsToAws, ToolConnection, useAwsShown, useAwsTools, wordsOf } from "@/pages/aws-connection";
import { ManageManyCards } from "@/pages/manage-many/Cards";
import { MayDo } from "@/pages/tool-page/MayDo";
import { ToolSettingsPage } from "@/pages/tool-settings";
import { olderTool, useToolSettings } from "@/lib/tool-settings";
import { ToolScreen } from "@/pages/setup-screens/ToolScreen";
import { useToolScreen } from "@/lib/setup-screens";
import { useToast } from "@/shell/toast";

export { shown };

type Values = Record<string, unknown>;

/** The mark on a setting whose change waits for the person (a tool's `needs_aws`), and the line under it in the card:
 *  saving only records what is wanted, the tool lists it under Needs you, and once the person agrees there the tool
 *  still asks before it changes each bucket. A setting that is not about single buckets
 *  sends its own true line (`asks_line`), which is shown instead. */
export const ASKS_FIRST = "Asks you first";
export const ASKS_FIRST_LINE = "Saving here doesn't change AWS yet. The change waits under Needs you. Once you agree to it there, Tidewater still asks before it changes each bucket.";

/** On a card that a pick on another page filled in. */
export const PICKED = "Filled in from your pick. Nothing is saved until you press Save.";

/** The console's form field for a setting (the same parts as a tool's forms). */
function asField(f: SettingField): FieldDef {
  const kind = f.kind === "toggle" ? "check" : f.kind === "list" ? (f.choices ? "choices" : "list") : f.kind;
  return { key: f.key, label: f.label + (f.kind === "number" && f.unit ? ` (${f.unit})` : ""), kind, required: true,
    choices: f.choices, help: f.kind === "list" && !f.choices && !/per line/i.test(f.help || "") ? [f.help, "One per line."].filter(Boolean).join(" ") : f.help,
    placeholder: f.placeholder, min: f.kind === "number" ? f.min : undefined, search: f.kind === "choice" && (f.choices?.length || 0) > 12 };
}

/** What the card edits: a list without choices as lines of text, a number as typed. */
function toDraft(s: SettingsSection, values: Values): Values {
  return Object.fromEntries(s.fields.map((f) => {
    const v = values[f.key];
    if (f.kind === "list" && !f.choices) return [f.key, Array.isArray(v) ? v.join("\n") : ""];
    // A number the tool keeps stays a number until it is typed over, so "1.125" it sent is never asked about.
    if (f.kind === "number") return [f.key, v === null || v === undefined ? "" : typeof v === "number" ? v : String(v)];
    return [f.key, v ?? (f.kind === "toggle" ? false : f.kind === "list" ? [] : "")];
  }));
}

/** The card's values as the tool takes them; problems found here (an empty or non-number) per field. */
function fromDraft(s: SettingsSection, d: Values): { values: Values; problems: Record<string, string> } {
  const values: Values = {};
  const problems: Record<string, string> = {};
  for (const f of s.fields) {
    const v = d[f.key];
    if (f.kind === "list" && !f.choices) {
      values[f.key] = [...new Set(String(v ?? "").split("\n").map((x) => x.trim()).filter(Boolean))];
    } else if (f.kind === "number") {
      const typed = readTyped(v);
      const n = "value" in typed ? typed.value : NaN;
      if ("problem" in typed) problems[f.key] = typed.problem === NOT_A_NUMBER ? "a number" : typed.problem;
      else if (f.min !== undefined && n < f.min) problems[f.key] = `at least ${f.min}`;
      else if (f.max !== undefined && n > f.max) problems[f.key] = `at most ${f.max}`;
      else values[f.key] = n;
    } else if (f.kind === "text") {
      values[f.key] = String(v ?? "").trim();
    } else {
      values[f.key] = v;
    }
  }
  return { values, problems };
}

/**
 * Settings > a tool: the tool's own setup, drawn from the sections its manifest describes, one card each, with the tool's status lines on
 * top. Edit opens the section in a pop-up card; Save sends that section to the tool (through the console, which
 * checks it first), and the tool checks and saves it straight away. A setting marked "Asks you first" changes
 * something in the cloud: the tool keeps what was asked for and asks in Needs you before it changes anything.
 */
export function PluginSettingsPage() {
  const { plugin = "" } = useParams();
  const me = useMe();
  const team = isTeam(me.data);
  const qc = useQueryClient();
  const toast = useToast();
  const key = ["plugin-settings", plugin];
  const q = useQuery({ queryKey: key, enabled: team, queryFn: () => getJson<SettingsDoc>(settingsApi(plugin)),
    // "It has none" is an answer: not asked twice, nor again and again beside the page the tool sends.
    retry: (n, e) => n < 1 && !(e instanceof ApiError && (e.status === 0 || e.status === 404)),
    refetchInterval: (s) => (s.state.status === "error" && !qc.getQueryCache().find({ queryKey: ["plugins", plugin, "settings-page"], exact: false })?.state.data ? FAILED_POLL : false) });
  const list = usePlugins(me.data).data;
  const failure = useFailure(plugin, q);
  // The settings as the tool's own cards, from a tool that sends them; any other tool's page is as below.
  const cards = useToolScreen(plugin, team, true);
  const info = list?.plugins.find((p) => p.id === plugin);
  useRegionRow(!cards.isPending && (!!cards.data || !!q.data));
  // A tool that connects to AWS has its connection and Disconnect here too, also one with nothing else to set.
  const awsShown = useAwsShown();
  const nothingToSet = !q.data && failure instanceof ApiError && failure.status === 404;
  const aws = useAwsTools(awsShown && nothingToSet).data?.find((t) => t.tool === plugin);
  // Without such cards: a page of settings the tool sends itself, in one of three shapes (contract section 5, "Which shape is drawn"). With
  // `kind: "settings"` it stands alone when the tool describes none, else under them; the other is asked for once that one is known not to be
  // there. An older tool has neither and the page is as before.
  const [params] = useSearchParams();
  const example = (me.data?.sample && params.get("example")) || undefined;   // a sample's other states
  const says = !!info?.settings_page;
  const sent = useSettingsPage(plugin, { q: "", page: 1, example }, team && (nothingToSet || (says && !!q.data)) && !cards.isPending && !cards.data);
  // Rows, each changed by a plan (setting-rows.tsx): the third shape, of a tool that says it sends its settings and answered that it is not the second.
  const rows = useSettingRows(plugin, team && says && !cards.isPending && !cards.data && sent.error instanceof ApiError && sent.error.status === 404);
  const asRows = says && !sent.data && (!!rows.data || (!!rows.error && !(rows.error instanceof ApiError && rows.error.status === 404)));
  const own = useToolSettings(plugin, team && nothingToSet && !says && !!sent.error && !!info);
  // The section with its values as they were when the card opened: another tab may save while it is open.
  const [editing, setEditing] = useState<{ key: string; was: Values; rule?: boolean; picked?: boolean } | null>(null);
  const [draft, setDraft] = useState<Values>({});
  const [back, setBack] = useState(false);
  const [moved, setMoved] = useState("");
  const here = useHere();
  const keyOf = (s: string) => `settings ${plugin} ${s}`;
  const typedSoFar = useMemo(() => ({ was: editing?.was ?? {}, draft, rule: editing?.rule }), [editing, draft]);
  useDraft(editing && keyOf(editing.key), typedSoFar, !!editing && !same(draft, editing.was));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (body: { section: string; values: Values; base?: string; rule?: true }) => putJson<SettingsDoc>(settingsApi(plugin), body),
    onSuccess: (doc) => {
      qc.setQueryData(key, doc);
      saved();
    },
  });
  const saved = () => {
    qc.invalidateQueries({ queryKey: ["plugins", "needs"] });
    sendTabEvent({ kind: "settings", area: "plugin", plugin });
  };
  const once = useOnce();
  const { lost, turn, failed, setFailed, looking, look, fresh } = useLostSave<{ values: Values; waiting: Record<string, string> }, SettingsDoc>(q);

  /** pick: values somebody picked on another page of the tool, over the saved ones. */
  const open = (s: SettingsSection, values: Values, pick?: Fill) => {
    const now = toDraft(s, values);
    const before = pick ? undefined : keptDraft<{ was: Values; draft: Values; rule?: boolean }>(keyOf(s.key));
    setDraft(before ? before.draft : pick ? toDraft(s, { ...values, ...pick.values }) : now);
    setBack(!!before); setMoved("");
    setErrors({});
    fresh();
    setEditing({ key: s.key, was: before ? before.was : now, rule: pick ? pick.rule : before?.rule, picked: !!pick });
  };
  // A pick on another page of the tool (lib/busy-hours.ts) opens its section once, filled in. Nothing is saved until the person presses Save.
  const place = useLocation(), navigate = useNavigate(), taken = useRef("");
  useEffect(() => {
    const pick = fillOf(place.state);
    // Once: the router lets go of the state later than this page draws again.
    if (!pick || !q.data?.answering || taken.current === place.key) return;
    taken.current = place.key;
    navigate(place, { replace: true, state: null });
    const s = q.data.sections.find((x) => x.key === pick.section);
    if (s) open(s, q.data.values, pick);
  }, [place, q.data]); // eslint-disable-line react-hooks/exhaustive-deps

  if (me.isLoading) return <Loading what="the settings" />;
  if (!q.data && failure && (notHere(list, plugin).waiting || refusedTool(list, plugin))) return <NotHere list={list} plugin={plugin} gone="" />;
  if (cards.isPending && cards.fetchStatus !== "idle") return <Waiting what="the settings" />;
  if (nothingToSet && cards.data && info) return <div className="flex flex-col gap-5"><ToolScreen info={info} screen={cards.data} /></div>;
  // First: after a change every page is asked for again, and this one with its open card must not give way to "waiting" meanwhile.
  if (nothingToSet && own.data && !sent.data) return <ToolSettingsPage plugin={plugin} />;
  if (nothingToSet && asRows) return <SettingRowsPage plugin={plugin} />;
  if (nothingToSet && !cards.data && (sent.isPending || own.isLoading || rows.isLoading)) return <Waiting what="the settings" />;
  if (nothingToSet && (sent.data || says)) return <SentSettingsPage key={plugin} plugin={plugin} example={example} after={aws ? <ToolConnection tool={plugin} /> : <MayDo tool={plugin} />} />;
  if (nothingToSet && own.error && !olderTool(own.error)) return <ToolSettingsPage plugin={plugin} />;
  if (nothingToSet && aws) return <div className="flex flex-col gap-5"><PageHead title={`${wordsOf(aws).full} settings`} /><ToolConnection tool={plugin} /></div>;
  // No such tool, or a tool with nothing to set: a plain page with a way on, not a failure to try again (it is still asked for again).
  if (!q.data && list && failure instanceof ApiError && failure.status === 404) {
    return <NotHere list={list} plugin={plugin} tool={info}
      gone={info ? `${info.name} has no settings.` : "This tool is not plugged in just now, so it has no settings here (it may have been removed)."} />;
  }
  if (!q.data) return failure ? <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} /> : <Waiting what="the settings" />;
  const doc = q.data;
  const section = doc.sections.find((s) => s.key === editing?.key);

  /** A setting's problem goes once that setting is changed. */
  const edit = (k: string, v: unknown) => {
    setDraft({ ...draft, [k]: v });
    setErrors(({ [k]: _, ...rest }) => rest);
  };
  const close = () => { forgetDraft(editing && keyOf(editing.key)); setEditing(null); fresh(); };
  /** The section holds what was sent; a setting that needs a yes may wait for it instead (since that Save, not before). */
  const holds = (now: SettingsDoc, s: SettingsSection, sent: { values: Values; waiting: Record<string, string> }) => {
    const [a, b] = [toDraft(s, now.values), toDraft(s, sent.values)];
    return s.fields.every((f) => same(a[f.key], b[f.key]) || (f.needs_aws && !!now.waiting[f.key] && now.waiting[f.key] !== sent.waiting[f.key]));
  };
  /** Says so when the section's values are no longer the ones the card opened with; what was changed in it stays. */
  const changed = (latest: SettingsDoc, was: Values): boolean => {
    const s = latest.sections.find((x) => x.key === editing?.key);
    if (!s || !editing) return false;
    const now = toDraft(s, latest.values);
    if (same(now, was)) return false;
    setEditing({ ...editing, was: now });
    setDraft((d) => carryOver(was, d, now));
    setMoved(MOVED_WORDS);
    return true;
  };
  const submit = async () => {
    if (!section || !editing) return;
    setFailed("");
    const from = document.activeElement;
    const wrong = (found: Record<string, string>) => { setErrors(found); focusWrong(Object.keys(found).map((k) => `pf-${k}`), from, Object.keys(found).length ? ["settings-refusal"] : []); };
    const card = turn.current;
    let { was } = editing;
    // Read the settings again first if another tab saved them (or a read is on its way), so a tool that sends no
    // base cannot be saved over the other tab's change unseen.
    let latest = doc;
    if (lost.current) {
      // The last Save was never answered: what it did comes first.
      const now = await look();
      if (card !== turn.current) return;
      if (!now?.answering) { setFailed(now?.problem ? lostWords(new ApiError(503, now.problem)) : LOST_SAVE); return; }
      const s = now.sections.find((x) => x.key === editing.key);
      const typed = s && fromDraft(s, draft);
      if (!editing.rule && s && typed && !Object.keys(typed.problems).length && holds(now, s, { ...lost.current, values: typed.values })) {
        saved(); toast("Saved.", "ok"); close();
        return;
      }
      if (s && holds(now, s, lost.current)) { was = toDraft(s, now.values); setEditing({ ...editing, was }); }
      latest = now;
      lost.current = null;
    } else if (q.isFetching || qc.getQueryState(key)?.isInvalidated) {
      const again = await look();
      if (card !== turn.current) return;   // cancelled meanwhile
      if (again) latest = again;
    }
    if (changed(latest, was)) return;
    const sec = latest.sections.find((s) => s.key === editing?.key);
    if (!sec) return;
    setMoved("");
    const { values, problems } = fromDraft(sec, draft);
    wrong(problems);
    if (Object.keys(problems).length) return;
    const aws = sec.fields.filter((f) => f.needs_aws && !same(values[f.key], latest.values[f.key]));
    try {
      const after = await save.mutateAsync({ section: sec.key, values, ...(latest.base ? { base: latest.base } : {}), ...(editing.rule ? { rule: true as const } : {}) });
      toast(after.message || (aws.length ? "Saved. Nothing changes in AWS until you say yes in Needs you." : "Saved."), "ok");
      if (card === turn.current) close();
    } catch (e) {
      const say = (words: string) => { if (here.current && card === turn.current) setFailed(words); else toast(words, "crit"); };
      if (unsure(e)) {
        const sent = { values, waiting: latest.waiting };
        if (card === turn.current) lost.current = sent;
        const now = await look();
        // That a pick was a pick cannot be read back, so such a save is sent again rather than taken for done.
        const there = !!now?.answering && holds(now, sec, sent);
        if (there && !editing.rule) {
          saved(); toast("Saved.", "ok");
          if (card === turn.current) close();
        } else say(now?.answering && !there ? NOT_SAVED : lostWords(e));
      } else if (e instanceof ApiError && e.status === 409) {
        // The card stays with what was changed in it (it closed before, and that was lost).
        toast(e.message, "crit");
        const latest = (await q.refetch()).data;
        if (latest && !changed(latest, was)) setMoved(MOVED_WORDS);
      } else if (e instanceof ApiError && Object.keys(e.fields).length) {
        // Problems on the card's fields go under them; any the tool names by another key (one not on this card)
        // are shown at the card's foot with the tool's sentence, never dropped, each once and without its key.
        const mine = new Set(section.fields.map((f) => f.key));
        const on = Object.fromEntries(Object.entries(e.fields).filter(([k]) => mine.has(k)));
        const off = Object.entries(e.fields).filter(([k]) => !mine.has(k)).map(([, v]) => v);
        wrong(off.length ? { ...on, _: refusalRest(e, off) } : on);
        if (!here.current) toast(refusalRest(e, Object.values(e.fields)), "crit");
      } else {
        say(e instanceof Error && e.message ? e.message : "Could not save the settings.");
      }
    }
  };

  const card = section && (
    <Sheet open onOpenChange={(o) => !o && close()} title={`${doc.plugin.label}: ${section.label}`}
      icon={<SlidersHorizontal className="size-4 text-accent" aria-hidden />}
      footer={(
        <div className="flex flex-wrap items-center gap-2">
          {/* Beside the buttons, so it is in sight on a long card too. */}
          {failed && <div className="basis-full"><Problem error={new Error(failed)} /></div>}
          <NeedsLook on={!save.isPending && Object.keys(errors).length > 0} className="flex-1" />
          <Dialog.Close asChild><Button>Cancel</Button></Dialog.Close>
          <Button variant="primary" disabled={save.isPending || looking} onClick={() => once(submit, String(turn.current))}>{looking ? "Checking…" : save.isPending ? "Saving…" : "Save"}</Button>
        </div>
      )}>
      <div className="flex flex-col gap-4">
        <DraftNote back={back} moved={moved} />
        {editing?.picked && <p role="note" className="rounded-tile bg-info-soft px-4 py-3">{PICKED}</p>}
        {section.line && <p className="text-muted">{section.line}</p>}
        {section.fields.map((f) => (
          <div key={f.key} className="flex flex-col gap-1.5">
            {f.kind === "toggle" ? (
              <FieldInput f={asField(f)} value={draft[f.key]} set={(v) => edit(f.key, v)} error={errors[f.key]} />
            ) : (
              <FieldInput f={asField(f)} value={draft[f.key]} set={(v) => edit(f.key, v)} error={errors[f.key]} helpLines={2} />
            )}
            {f.needs_aws && (
              <p className="flex flex-wrap items-center gap-2 text-caption text-warn">
                <StatusPill tone="warn">{ASKS_FIRST}</StatusPill>
                {f.asks_line || ASKS_FIRST_LINE}
              </p>
            )}
          </div>
        ))}
        {errors._ && <p id="settings-refusal" role="alert" className="text-caption text-crit">{errors._}</p>}
      </div>
    </Sheet>
  );

  return (
    <div className="flex flex-col gap-5">
      {cards.data && info ? <ToolScreen info={info} screen={cards.data} /> : <PageHead title={`${doc.plugin.label} settings`} sub={doc.line || `How ${doc.plugin.name} is set up. Saved to the tool straight away.`} />}
      {doc.problem && (
        <div className="flex flex-col items-start gap-2">
          <div role="alert" className="w-full rounded-card border border-crit/40 bg-crit-soft px-[18px] py-3 text-[13px] text-crit">{doc.problem}</div>
          {!doc.answering && <TryAgain asking={q.isFetching} again={(how) => q.refetch(how).then((r) => ({ isError: r.isError || !r.data?.answering }))} />}
        </div>
      )}
      {doc.status.length > 0 && <ChecksCard checks={doc.status} />}
      {!cards.data && !doc.sections.length && <NoData box why={`${doc.plugin.name} has nothing to set up here.`} next="Nothing to do: it works as it is." />}
      <ManageManyCards plugin={plugin} enabled={team && doc.answering !== false && cards.data?.state !== "not-connected"} />
      {cards.data?.state !== "not-connected" && doc.sections.map((s) => (
        <ListCard key={s.key} title={s.label} sub={s.line}
          right={s.fields.length > 0 && <Button disabled={!doc.answering} aria-label={`Edit ${s.label}`} onClick={() => open(s, doc.values)}>Edit</Button>}>
          {!!s.newer?.length && (
            <p role="note" className="px-[18px] pb-3 text-[13px] text-warn">
              Not shown: {s.newer.join(", ")}. This console does not know how to set {s.newer.length === 1 ? "it" : "them"}, and {s.newer.length === 1 ? "its value stays" : "their values stay"} as the tool has {s.newer.length === 1 ? "it" : "them"}. A newer console may: look under Settings &gt; Updates.
            </p>
          )}
          {/* The same column widths in every section; below 1024 px each row is two columns with its pills below (the
              Redshift tool's long labels and values crushed three columns to a word a line and pushed the pills off
              the card). */}
          {!s.fields.length ? !s.newer?.length && <NoData className="px-[18px] pb-4 pt-0" why="Nothing to set here." next="Nothing to do: the tool has no settings in this part." /> : <Table head={["Setting", "Value", ""]} label={s.label} fixed headRow="flex sm:grid sm:grid-cols-2 lg:table-row"
            cols={["lg:w-[38%]", "", "hidden w-[250px] lg:table-cell"]} sortId={`settings-tool-${plugin}-${s.key}`}>
            {s.fields.map((f) => {
              const v = doc.values[f.key];
              const isDefault = f.default !== undefined && same(v, f.default);
              const blank = f.kind === "list" ? !(Array.isArray(v) && v.length) : v === "" || v === null || v === undefined;
              return (
                <tr key={f.key} data-setting={f.key} className="grid sm:grid-cols-2 lg:table-row">
                  <td className="align-top [overflow-wrap:anywhere]">
                    <div className="font-medium">{f.label}</div>
                    {f.help && <div className="text-caption text-muted"><Whole text={f.help} /></div>}
                  </td>
                  <td className="align-top [overflow-wrap:anywhere]" data-sort={blank ? "" : undefined}>
                    <div className={f.kind === "text" && v ? "whitespace-pre-wrap" : undefined}>{shown(f, v)}</div>
                    {doc.waiting[f.key] && <div className="mt-1 text-caption text-warn">{doc.waiting[f.key]}</div>}
                  </td>
                  <td className="sm:col-span-2 align-top max-lg:!pt-0 empty:hidden lg:text-end">
                    <span className="inline-flex flex-wrap gap-1.5 empty:hidden lg:justify-end">
                      {f.needs_aws && <StatusPill tone="warn">{ASKS_FIRST}</StatusPill>}
                      {isDefault && <StatusPill tone="muted">Default</StatusPill>}
                    </span>
                  </td>
                </tr>
              );
            })}
          </Table>}
        </ListCard>
      ))}
      {says && !cards.data && (asRows ? <SettingRowsPage plugin={plugin} bare /> : <SentSettingsPage key={plugin} plugin={plugin} example={example} embedded />)}
      {!cards.data && (awsShown && connectsToAws(info?.setup_steps) ? <ToolConnection tool={plugin} /> : <MayDo tool={plugin} />)}
      {card}
    </div>
  );
}
