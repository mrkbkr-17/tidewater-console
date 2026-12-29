import * as Dialog from "@radix-ui/react-dialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Tags as TagsIcon, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { DraftNote } from "@/components/blocks/draft-note";
import { Field, inputClass } from "@/components/blocks/form-kit";
import { Loading, PageHead, Problem } from "@/components/blocks/page-head";
import { usePluginActions } from "@/components/blocks/plugin-kit";
import { ReadProblem, useFailure } from "@/components/blocks/tool-read";
import { ListCard, Table } from "@/components/blocks/tiles";
import { Button } from "@/components/ui/button";
import { ButtonRow } from "@/components/ui/button-row";
import { ChoiceBoxes } from "@/components/ui/choice-boxes";
import { FoldedText } from "@/components/ui/folded";
import { Sheet } from "@/components/ui/sheet";
import { StatusPill } from "@/components/ui/status-pill";
import { ApiError, getJson, postJson, putJson } from "@/lib/api";
import { untilRead } from "@/lib/busy";
import { carryOver, forgetDraft, keptDraft, MOVED_WORDS, same, useDraft, useHere } from "@/lib/drafts";
import { focusWrong } from "@/lib/focus";
import { clock, listed, plural, toMs, when } from "@/lib/format";
import { LOST_SAVE, lostWords, NOT_SAVED, unsure, useLostSave } from "@/lib/lost";
import { useOnce } from "@/lib/once";
import { isTeam, useMe } from "@/lib/queries";
import { sendTabEvent } from "@/lib/tabs";
import { anyValue, BUILT_IN, goodWords, isOwn, looksLike, nameTrouble, sameName, SEED, type TagRule } from "@/lib/tags";
import { cn } from "@/lib/utils";
import { useToast } from "@/shell/toast";

// Settings > Tags: the one list of tag names and values that every tool's forms offer. A change here changes the list on this computer, never a tag in AWS.

export type { TagRule };
/** The one list (the file every Tidewater tool reads; the toolkit's tags module). */
export interface TagRulesDoc { file: string; exists: boolean; rules: TagRule[]; other_tags?: boolean; base: string; problem: string | null; saved?: boolean }
interface Thing { id: string; name: string; tags: Record<string, string> }
interface ToolTags { id: string; name: string; read_at: string | null; total: number; tags: { key: string; values: { value: string; count: number }[] }[]; things: Thing[] }
interface Used { tools: ToolTags[]; to_copy: string[] }
type Found = Thing & { tool: string; toolName: string };

const PATH = "/api/v1/settings/tags";
/** The list, asked again while the server has not read it yet. */
const useTagRules = (enabled: boolean) => useQuery({ queryKey: ["tag-rules"], enabled, queryFn: () => getJson<TagRulesDoc>(PATH), refetchInterval: untilRead });

/** The list with the three every form has, also where an older file lacks them. This is what is shown and saved. */
const listOf = (doc: TagRulesDoc): TagRule[] => [...SEED.filter((s) => !doc.rules.some((r) => r.key === s.key)), ...doc.rules];

/** What the card edits; `add`: what stands in the box for a new value. */
interface Draft { key: string; rule: TagRule["rule"]; values: string[]; more: boolean; help: string; add: string }
const toDraft = (r?: TagRule): Draft => ({ key: r?.key || "", rule: r?.rule || "suggested", values: r?.values || [], more: !!r?.new_values, help: r?.help || "", add: "" });
const split = (text: string) => text.split(/[,\n]/).map((v) => v.trim()).filter(Boolean);
const fromDraft = (d: Draft): TagRule => {
  const values = [...new Set([...d.values, ...split(d.add)])];
  return { key: d.key.trim(), rule: d.rule, values, help: d.help.trim(), ...(d.more && values.length ? { new_values: true } : {}) };
};
/** The tag is there just as it was sent. */
const thereAs = (rules: TagRule[], sent: TagRule) => rules.find((r) => r.key === sent.key && same(toDraft(r), toDraft(sent)));

/** Why a new name can't be on the list. */
function newName(key: string, rules: TagRule[]): string {
  if (!key) return "Enter a name for the tag, like cost-center.";
  const bad = nameTrouble(key);
  if (bad) return bad;
  if (isOwn(key)) return `Tidewater adds ${key} by itself. Use another name.`;
  const names = rules.map((r) => r.key), other = sameName(key, names);
  return names.includes(key) ? `${key} is already on the list.` : other ? `${other} is already on the list. AWS would see "${key}" as another tag.` : "";
}

/** What the tools see of one tag in AWS. */
function usedOf(tools: ToolTags[], key: string) {
  const counts = new Map<string, number>();
  for (const t of tools) for (const row of t.tags) if (row.key === key) for (const v of row.values) counts.set(v.value, (counts.get(v.value) || 0) + v.count);
  const on = [...counts.values()].reduce((a, b) => a + b, 0);
  return { on, missing: tools.reduce((a, t) => a + t.total, 0) - on, counts };
}
const thingsOf = (tools: ToolTags[]): Found[] => tools.flatMap((t) => t.things.map((x) => ({ ...x, tool: t.id, toolName: t.name })));
const has = (t: Thing, key: string) => Object.hasOwn(t.tags, key);
const verb = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** When the tools read AWS: the oldest of their times. */
function readAt(tools: ToolTags[]): string {
  const times = tools.flatMap((t) => toMs(t.read_at) ?? []);
  if (!times.length) return "";
  const t = Math.min(...times);
  return new Date(t).toDateString() === new Date().toDateString() ? `today at ${clock(t)}` : when(t);
}

/** For a change without a card (a removal, tags brought in, who may add tags), when no answer came. */
const NOTHING_DONE = "The connection dropped before the console answered, and nothing was changed. Try again.";
const NOT_KNOWN = "The console didn’t answer, so this page can’t tell whether your change was saved. When the connection is back, open this page again and check.";
/** The tag of the open card is no longer on the list. */
const TAKEN_OFF = "This tag was taken off the list while you had it open. Your changes aren’t saved yet. To put the tag back with your changes, choose Save.";

const LINK = "touch-44 min-h-6 rounded-[4px] text-start text-[13px] font-medium text-accent hover:underline";
type Card = { at: "edit" } | { at: "remove"; rule: TagRule } | { at: "things"; key: string } | { at: "bring" } | { at: "other"; key: string };

/**
 * Settings > Tags (console team): the one list of tags every tool's forms pick from. A change is saved straight away to the file the tools
 * read, and never changes anything in AWS. The counts come from the tools that say what they see (GET /v1/tags).
 */
export function TagsPage() {
  const me = useMe();
  const team = isTeam(me.data);
  const q = useTagRules(team);
  const used = useQuery({ queryKey: ["tags-used"], enabled: team, queryFn: () => getJson<Used>(`${PATH}/used`), staleTime: 60_000, retry: false });
  const qc = useQueryClient();
  const toast = useToast();
  const [card, setCard] = useState<Card | null>(null);
  // The tag as it was when its card opened (null: a new one), never its place in the list: another tab may have changed the list since.
  const [editing, setEditing] = useState<{ was: TagRule | null } | null>(null);
  const [draft, setDraft] = useState<Draft>(toDraft());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [back, setBack] = useState(false);
  const [moved, setMoved] = useState("");
  const [opened, setOpened] = useState<{ thing: Found; n: number } | null>(null);
  const [copied, setCopied] = useState<{ tool: string; key: string; values: string[] }[]>([]);
  /** Why a change without a card did not work: on the page until the next try. */
  const [pageFail, setPageFail] = useState("");
  const here = useHere();
  const keyOf = (was: TagRule | null) => `tags ${was ? was.key : ""}`;
  const typedSoFar = useMemo(() => ({ was: editing?.was ?? null, draft }), [editing, draft]);
  useDraft(editing && keyOf(editing.was), typedSoFar, !!editing && !same(draft, toDraft(editing.was || undefined)));
  const tellTabs = () => { sendTabEvent({ kind: "settings", area: "tags" }); void qc.invalidateQueries({ queryKey: ["tag-list"] }); };
  const save = useMutation({
    mutationFn: (body: { rules: TagRule[]; other_tags: boolean; base: string }) => putJson<TagRulesDoc>(PATH, body),
    onSuccess: (doc) => { qc.setQueryData(["tag-rules"], doc); tellTabs(); },
  });
  const once = useOnce();
  const sentFrom = useRef<Element | null>(null);
  const { lost, turn, failed, setFailed, looking, look, fresh } = useLostSave<TagRule, TagRulesDoc>(q);
  const failure = useFailure("tag-rules", q);

  // The first time a tool brings the tags of its own settings, they are copied to the list, once for each tool. The server remembers which.
  const copying = useRef(false);
  const toCopy = !!used.data?.to_copy?.length && !!q.data && !q.data.problem;
  useEffect(() => {
    if (!toCopy || copying.current) return;
    copying.current = true;
    postJson<{ added: { tool: string; key: string; values: string[] }[] }>(`${PATH}/copy`, {}).then((r) => {
      setCopied(r.added);
      void qc.invalidateQueries({ queryKey: ["tag-rules"] });
      tellTabs();
    }).catch((e: unknown) => setPageFail(e instanceof Error ? e.message : "The tags could not be copied."));
  }, [toCopy]); // eslint-disable-line react-hooks/exhaustive-deps

  // A form's link "Add it in Settings, Tags" opens the card with what was typed there.
  const [query, setQuery] = useSearchParams();
  const asked = q.data && (query.get("add") ?? query.get("edit"));
  useEffect(() => {
    if (!asked || !q.data) return;
    const rule = query.has("edit") ? listOf(q.data).find((r) => r.key === asked) || null : null, value = query.get("value") || "";
    open(rule, rule ? {} : { key: asked });
    if (value) setDraft((d) => ({ ...d, add: value }));
    setQuery({}, { replace: true });
  }, [asked]); // eslint-disable-line react-hooks/exhaustive-deps

  if (me.isLoading) return <Loading what="the tags" />;
  const head = <PageHead title="Tags" sub="One list for every tool. People pick tags from it when they make or change something, so a tag is always spelled the same in AWS." />;
  if (!q.data) return failure ? <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} /> : <Loading what="the tags" />;
  const doc = q.data, rules = listOf(doc), other = !!doc.other_tags, tools = used.data?.tools || [], all = thingsOf(tools);

  function open(rule: TagRule | null, first: Partial<Draft> = {}) {
    const before = keptDraft<{ was: TagRule | null; draft: Draft }>(keyOf(rule));
    setDraft({ ...(before ? before.draft : toDraft(rule || undefined)), ...first });
    setBack(!!before); setMoved(""); setErrors({});
    fresh();
    setEditing({ was: before ? before.was : rule });
    setCard({ at: "edit" });
  }
  /** A field's problem goes once that field is changed. */
  const edit = (part: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...part }));
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !(k in part) && !(k === "values" && ("add" in part || "more" in part)))));
  };
  const close = () => { forgetDraft(editing && keyOf(editing.was)); setEditing(null); setCard(null); fresh(); };
  /** The tag as it is there now, when it is no longer the one the card opened with. Says so and keeps what was changed. */
  const changed = (was: TagRule | null, now: TagRule[]): boolean => {
    if (!was) return false;
    const there = now.find((r) => r.key === was.key);
    if (there && same(there, was)) return false;
    forgetDraft(keyOf(was));
    setEditing({ was: there || null });
    if (there) setDraft((d) => carryOver(toDraft(was), d, toDraft(there)));
    setMoved(there ? MOVED_WORDS : TAKEN_OFF);
    return true;
  };
  /** Saves the whole list. `sent`: the tag of the open card. `isThere`: how to see that it was saved after all, when no answer came. */
  const store = async (on: TagRulesDoc, next: TagRule[], done: string, isThere: (now: TagRulesDoc) => boolean, sent?: TagRule, was?: TagRule | null, otherTags = !!on.other_tags) => {
    const mine = turn.current;
    const say = (words: string) => { if (!here.current) toast(words, "crit"); else if (sent && mine === turn.current) setFailed(words); else setPageFail(words); };
    setPageFail("");
    try {
      await save.mutateAsync({ rules: next, other_tags: otherTags, base: on.base });
      toast(done, "ok");
      return true;
    } catch (e) {
      if (unsure(e)) {
        if (sent && mine === turn.current) lost.current = sent;
        const now = await look();
        if (now && isThere(now)) { tellTabs(); toast(done, "ok"); return true; }
        say(sent ? (now ? NOT_SAVED : lostWords(e)) : now ? NOTHING_DONE : NOT_KNOWN);
      } else if (e instanceof ApiError && e.status === 409) {
        toast(e.message, "crit");
        const now = (await q.refetch()).data;
        if (now && sent && !changed(was || null, listOf(now))) setMoved(MOVED_WORDS);
      } else if (e instanceof ApiError && sent && Object.keys(e.fields).length) {
        const at = next.indexOf(sent), wrong: Record<string, string> = {};
        for (const [k, v] of Object.entries(e.fields)) {
          const m = /^rules\.(\d+)\.?(\w*)$/.exec(k);
          if (m && Number(m[1]) === at && !(was && (m[2] || "key") === "key")) wrong[m[2] || "key"] = v;   // the name has no box on a tag that is there
        }
        // A refusal for another tag's sake is said in its own words, not only as the heading.
        if (!Object.keys(wrong).length) say(Object.values(e.fields).join(" "));
        else if (!here.current) toast(`${e.message} ${Object.values(e.fields).join(" ")}`, "crit");
        else { setErrors(wrong); focusWrong(Object.keys(wrong).map((k) => `tag-${k}`), sentFrom.current); }
      } else say(e instanceof ApiError && Object.keys(e.fields).length ? Object.values(e.fields).join(" ") : e instanceof Error && e.message ? e.message : "Could not save the tags.");
      return false;
    }
  };
  const submit = async () => {
    if (!editing) return;
    setErrors({}); setFailed("");
    let { was } = editing;
    let on = doc;
    const rule = fromDraft(draft), oddValue = rule.values.find((v) => !goodWords(v));
    sentFrom.current = document.activeElement;
    const wrong: Record<string, string> = {};
    const name = was ? "" : newName(rule.key, rules);
    if (name && !lost.current) wrong.key = name;
    if (oddValue) wrong.values = `Use letters, digits, spaces and + - = . _ : / @ in "${oddValue}".`;
    else if (rule.key === "Environment" && !rule.values.length) wrong.values = "Keep at least one value for Environment.";
    if (Object.keys(wrong).length) { setErrors(wrong); focusWrong(Object.keys(wrong).map((k) => `tag-${k}`), sentFrom.current); return; }
    const done = `Saved. Every tool offers ${rule.key} this way from now on.`;
    const mine = turn.current;
    if (lost.current) {
      // The last Save was never answered: what it did comes first.
      const now = await look();
      if (mine !== turn.current) return;
      if (!now) { setFailed(LOST_SAVE); return; }
      if (thereAs(now.rules, rule)) { tellTabs(); toast(done, "ok"); close(); return; }
      const saved = thereAs(now.rules, lost.current);
      if (saved) { was = saved; setEditing({ was }); }
      on = now;
      lost.current = null;
    }
    const list = listOf(on);
    if (changed(was, list)) return;
    setMoved("");
    const next = was ? list.map((r) => (r.key === was!.key ? rule : r)) : [...list, rule];
    if (await store(on, next, done, (now) => !!thereAs(now.rules, rule), rule, was) && mine === turn.current) close();
  };
  const remove = async (gone: TagRule) => {
    const on = pageFail ? await look() ?? doc : doc, there = listOf(on).find((r) => r.key === gone.key);
    if (!there) toast(`${gone.key} is off the list already.`, "info");
    else if (!same(there, gone)) toast(`${gone.key} was changed meanwhile, so it was not removed. Look at it first.`, "crit");
    else await store(on, listOf(on).filter((r) => r !== there), `${gone.key} is off the list. Nothing in AWS changed.`, (now) => !now.rules.some((r) => r.key === gone.key));
  };
  const setOther = (to: boolean) => to !== other && once(() => store(doc, rules, to ? "Saved. People may type tags of their own." : "Saved. People pick tags from the list.",
    (now) => !!now.other_tags === to, undefined, undefined, to));
  const bring = (keys: string[]) => {
    const added = keys.map((key): TagRule => {
      const values = [...usedOf(tools, key).counts].sort((a, b) => b[1] - a[1]).map(([v]) => v).filter((v) => v && goodWords(v)).slice(0, 100).sort();
      return { key, rule: "suggested", values, help: "", ...(values.length ? { new_values: true } : {}) };
    });
    setCard(null);
    void once(() => store(doc, [...rules, ...added], `${plural(keys.length, "tag")} added as optional. Nothing in AWS changed.`, (now) => keys.every((k) => now.rules.some((r) => r.key === k))));
  };
  const openThing = (thing: Found) => { setCard(null); setOpened((o) => ({ thing, n: (o?.n || 0) + 1 })); };
  const shut = (o: boolean) => { if (!o) setCard(null); };
  const seen = <p className="mt-4 text-caption text-muted">Only what your connected tools can see.{readAt(tools) && ` Read ${readAt(tools)}.`}</p>;

  const inAws = (r: TagRule) => {
    if (!tools.length) return <span className="text-muted">{used.isPending ? "Counting…" : "Not known yet"}</span>;
    const u = usedOf(tools, r.key);
    return (
      <div className="flex flex-col items-start gap-1">
        <button type="button" className={LINK} aria-label={`${r.key}: ${u.on ? `on ${plural(u.on, "thing")}` : "not used yet"}`} onClick={() => setCard({ at: "things", key: r.key })}>{u.on ? `On ${plural(u.on, "thing")}` : "Not used yet"}</button>
        {r.rule === "required" && u.missing > 0 && <button type="button" className={cn(LINK, "rounded-[6px] bg-warn-soft px-2 text-warn")} aria-label={`${r.key}: missing on ${u.missing}`} onClick={() => setCard({ at: "things", key: r.key })}>Missing on {u.missing}</button>}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      {head}
      {doc.problem && <div role="alert" className="rounded-card border border-crit/40 bg-crit-soft px-[18px] py-3 text-[13px] text-crit">{doc.problem}</div>}
      {pageFail && <Problem error={new Error(pageFail)} />}
      {copied.length > 0 && <p role="status" className="rounded-card border border-line bg-panel px-[18px] py-3 text-[13px]">
        Copied to this list from the settings of {listed([...new Set(copied.map((c) => c.tool))])}: {copied.map((c) => (c.values.length ? `${c.key} (${c.values.join(", ")})` : c.key)).join("; ")}. Nothing in AWS changed.</p>}
      <ListCard setting="tag-rules" title="Your tags" sub={doc.exists ? `${plural(rules.length, "tag")}. Changes here never change anything in AWS.`
        : "No list is saved yet, so each tool uses its own settings. Your first change here starts the list. It never changes anything in AWS."}
        right={<ButtonRow end>
          <Button onClick={() => setCard({ at: "bring" })} disabled={!used.data}>Bring in tags from AWS</Button>
          <Button variant="primary" onClick={() => open(null)}><Plus aria-hidden />Add a tag</Button>
        </ButtonRow>}>
        <Table head={["Tag", "On the form", "Values", "In AWS now", ""]} label="Your tags" fold sortId="settings-tags">
          {[...rules].sort((a, b) => Number(b.rule === "required") - Number(a.rule === "required")).map((r) => (
            <tr key={r.key} role="row">
              <td role="cell" data-sort={r.key}><div className="min-w-0"><span className="font-medium">{r.key}</span>{r.help && <div className="text-caption text-muted">{r.help}</div>}</div></td>
              <td role="cell" data-label="On the form"><StatusPill tone={r.rule === "required" ? "info" : "muted"}>{r.rule === "required" ? "Required" : "Optional"}</StatusPill></td>
              <td role="cell" data-label="Values" data-sort={r.values.join(", ")}><div>{r.key === "Owner" ? "People and groups who can sign in" : r.values.length ? <>{r.values.slice(0, 5).join(", ")}{r.values.length > 5 && ` and ${r.values.length - 5} more`}</> : "Any value"}
                {r.values.length > 0 && r.new_values && <div className="text-caption text-muted">People can add a new one.</div>}</div></td>
              <td role="cell" data-label="In AWS now" data-sort={String(usedOf(tools, r.key).on)}>{inAws(r)}</td>
              <td role="cell" className="text-end">{r.key !== "Owner" && <Button size="sm" aria-label={`Edit ${r.key}`} onClick={() => open(r)}>Edit</Button>}</td>
            </tr>
          ))}
        </Table>
      </ListCard>
      <ListCard setting="other-tags" title="Tags that aren't on this list" sub={"\"env\" and \"Environment\" are two different tags in AWS. A fixed list keeps them from getting mixed up."}>
        <div className="px-[18px] pb-4"><Options name="other-tags" label="Tags that aren't on this list" value={other ? "yes" : "no"} disabled={save.isPending || !!doc.problem} pick={(v) => setOther(v === "yes")} options={[
          { value: "no", label: "Only admins add tags", line: "Recommended. Everyone picks from the list above." },
          { value: "yes", label: "People may also type their own", line: "The list is offered first." }]} /></div>
      </ListCard>
      <section className="rounded-card border border-line bg-panel px-[18px] py-3.5 shadow-[var(--shadow)]">
        <FoldedText short title="Tags Tidewater adds by itself" summary="card-label">
          <p className="mt-2 text-caption text-muted">Tidewater needs these. People don't fill them in, and they can't be changed here.</p>
          <dl className="mt-2 text-[13px]">
            {OWN_TAGS.map(([k, line]) => <div key={k} className="grid gap-x-4 border-b border-line py-2.5 last:border-b-0 sm:grid-cols-[200px_1fr]"><dt className="font-medium">{k}</dt><dd>{line}</dd></div>)}
          </dl>
        </FoldedText>
      </section>

      {card?.at === "edit" && editing && (
        <EditCard was={editing.was} draft={draft} edit={edit} errors={errors} setErrors={setErrors} rules={rules} tools={tools} close={close}
          note={<DraftNote back={back} moved={moved} />} failed={failed} busy={looking ? "Checking…" : save.isPending ? "Saving…" : ""}
          save={() => once(submit, String(turn.current))} remove={() => { const gone = editing.was!; close(); setCard({ at: "remove", rule: gone }); }} />
      )}
      {card?.at === "remove" && <RemoveCard rule={card.rule} on={usedOf(tools, card.rule.key).on} known={tools.length > 0} shut={shut} back={() => open(card.rule)}
        go={() => { const gone = card.rule; setCard(null); void once(() => remove(gone)); }} />}
      {card?.at === "things" && <ThingsCard rule={rules.find((r) => r.key === card.key)!} all={all} open={openThing} shut={shut} foot={seen} />}
      {card?.at === "bring" && <BringCard rules={rules} tools={tools} shut={shut} add={bring} show={(key) => setCard({ at: "other", key })} />}
      {card?.at === "other" && (
        <Sheet open onOpenChange={shut} title={`Things with ${card.key}`} footer={<div className="flex justify-end"><Button onClick={() => setCard({ at: "bring" })}>Back</Button></div>}>
          <p>Open each one to use {looksLike(card.key, rules.map((r) => r.key))} instead of {card.key}. Tidewater shows the change before anything happens in AWS.</p>
          <ThingRows list={all.filter((t) => has(t, card.key))} tag={card.key} open={openThing} />
        </Sheet>
      )}
      {opened && <ThingForm key={opened.n} thing={opened.thing} changed={() => { void qc.invalidateQueries({ queryKey: ["tags-used"] }); void qc.invalidateQueries({ queryKey: ["plugins", opened.thing.tool] }); }} />}
    </div>
  );
}

const OWN_TAGS = [
  ["ManagedBy", "Which tool made it, like tidewater-s3. Tidewater only changes things that have it."],
  ["DataSensitivity", "\"internal\" or \"confidential\". It comes from the Encryption choice on a bucket."],
  ["Names that start with Tw", "Settings a tool keeps on the thing itself, like how long old versions stay."],
];

/** One of a few answers, each a box with a line under it. */
function Options<T extends string>({ id, wrong, name, label, value, pick, options, disabled }: { id?: string; wrong?: boolean; name: string; label: string; value: T; pick: (v: T) => void; options: { value: T; label: string; line: string }[]; disabled?: boolean }) {
  return <ChoiceBoxes look="row" id={id} name={name} label={label} picked={[value]} onPick={pick} busy={disabled} wrong={wrong && `${id}-err`}
    options={options.map((o) => ({ value: o.value, title: o.label, text: o.line }))} />;
}

/** The card to add a tag to the list or change one. The three built-in tags keep their name. */
function EditCard({ was, draft, edit, errors, setErrors, rules, tools, close, note, failed, busy, save, remove }: {
  was: TagRule | null; draft: Draft; edit: (part: Partial<Draft>) => void; errors: Record<string, string>; setErrors: (e: Record<string, string>) => void; rules: TagRule[];
  tools: ToolTags[]; close: () => void; note: ReactNode; failed: string; busy: string; save: () => void; remove: () => void;
}) {
  const built = !!was && BUILT_IN.includes(was.key), box = useRef<HTMLInputElement>(null);
  const add = () => {
    const typed = split(draft.add), bad = typed.find((v) => !goodWords(v));
    if (bad) { setErrors({ ...errors, values: `Use letters, digits, spaces and + - = . _ : / @ in "${bad}".` }); return; }
    edit({ values: [...new Set([...draft.values, ...typed])], add: "" });
  };
  const used = was && tools.length ? usedOf(tools, was.key) : null;
  const lines = ["Nothing in AWS changes when you save."];
  if (was && used) {
    for (const v of was.values.filter((x) => !draft.values.includes(x))) {
      const c = used.counts.get(v) || 0;
      lines.push(c ? `${plural(c, "thing")} ${verb(c, "has", "have")} ${v}. ${verb(c, "It keeps", "They keep")} it until someone changes it.` : `Nothing uses ${v}.`);
    }
    if (draft.rule === "required" && was.rule !== "required") lines.push(used.missing ? `${plural(used.missing, "thing")} ${verb(used.missing, "doesn't", "don't")} have ${was.key}. They keep working. You can open each one and add it.` : "Everything already has it.");
  }
  if (was && draft.rule !== "required" && was.rule === "required") lines.push("Forms stop asking for it. It moves to Other tags.");
  if (!was && draft.rule === "required") lines.push("Every form asks for it from now on. Things you already have keep working without it.");
  // The name is looked at once it was left, as on a form.
  const leaveName = () => { const bad = draft.key.trim() && newName(draft.key.trim(), rules); if (bad) setErrors({ ...errors, key: bad }); };
  return (
    <Sheet open onOpenChange={(o) => !o && close()} title={was ? was.key : "Add a tag"} icon={<TagsIcon className="size-4 text-accent" aria-hidden />}
      footer={(
        <div className="flex flex-wrap items-center gap-2">
          {/* Beside the buttons, so it is in sight on a long card too. */}
          {failed && <div className="basis-full"><Problem error={new Error(failed)} /></div>}
          {was && !built && <Button variant="danger" onClick={remove}>Remove from the list</Button>}
          <span className="flex-1" />
          <Dialog.Close asChild><Button>Cancel</Button></Dialog.Close>
          <Button variant="primary" disabled={!!busy} onClick={save}>{busy || "Save"}</Button>
        </div>
      )}>
      <div className="flex flex-col gap-4">
        {note}
        {was ? <p className="text-caption text-muted">The name can't be changed. AWS would see a new name as another tag.</p> : (
          <Field label="Name" mark="Required" id="tag-key" error={errors.key} help="This is how it is spelled in AWS, in every tool. It can't be changed later." wholeHelp>
            <input id="tag-key" className={inputClass(!!errors.key)} value={draft.key} data-initial-focus autoComplete="off" placeholder="like cost-center" aria-invalid={!!errors.key}
              aria-describedby={errors.key ? "tag-key-err" : "tag-key-help"} onBlur={leaveName} onChange={(e) => edit({ key: e.target.value })} />
          </Field>
        )}
        <Field label="On the form" id="tag-rule" error={errors.rule} group>
          {built ? <p className="text-caption text-muted">Always required. It is part of every name.</p> : (
            <Options id="tag-rule" wrong={!!errors.rule} name="tag-rule" label="On the form" value={draft.rule} pick={(rule) => edit({ rule })} options={[
              { value: "suggested", label: "Optional", line: "People can add it." }, { value: "required", label: "Required", line: "Every new thing needs it." }]} />)}
        </Field>
        <Field label="Values" id="tag-values" error={errors.values} help="To add several, put a comma between them.">
          {draft.values.length > 0 && (
            <ul aria-label="Values" className="-m-1 flex max-h-44 flex-wrap gap-1.5 overflow-auto p-1">{/* room for the focus mark, which the scrolling box would cut */}
              {draft.values.map((v) => (
                <li key={v} className="inline-flex min-w-0 items-center rounded-control border border-line bg-panel-2 ps-2.5 text-[13px]"><span className="min-w-0 [overflow-wrap:anywhere]">{v}</span>
                  <button type="button" aria-label={`Remove ${v}`} className="touch-44 flex size-8 items-center justify-center text-muted hover:text-crit"
                    onClick={() => { edit({ values: draft.values.filter((x) => x !== v) }); box.current?.focus(); }}><X className="size-3.5" aria-hidden /></button></li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <input ref={box} id="tag-values" className={cn(inputClass(!!errors.values), "min-w-0 flex-1")} value={draft.add} autoComplete="off" placeholder="Add a value" aria-invalid={!!errors.values}
              aria-describedby={errors.values ? "tag-values-err" : "tag-values-help"} onChange={(e) => edit({ add: e.target.value })}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
            <Button type="button" onClick={() => { add(); box.current?.focus(); }}>Add</Button>
          </div>
        </Field>
        {was?.key !== "Environment" && (draft.values.length ? (
          <Options name="tag-more" label="Values people may use" value={draft.more ? "more" : "only"} pick={(v) => edit({ more: v === "more" })} options={[
            { value: "only", label: "Only these values", line: "People pick one from the list." }, { value: "more", label: "These, or a new one", line: "People can also type a value that isn't here." }]} />
        ) : !built && <p className="text-caption text-muted">No values: people can type anything.</p>)}
        <Field label="What it is for" mark="Optional" id="tag-help" error={errors.help} help="People see this line beside the tag.">
          <input id="tag-help" className={inputClass(!!errors.help)} value={draft.help} maxLength={200} autoComplete="off" placeholder="like Which budget pays for it" aria-invalid={!!errors.help}
            aria-describedby={errors.help ? "tag-help-err" : "tag-help-help"} onChange={(e) => edit({ help: e.target.value })} />
        </Field>
        <div className="rounded-tile bg-panel-2 px-4 py-3 text-[13px]"><p className="font-medium">What you already have in AWS</p>
          <ul className="mt-1 list-disc ps-5">{lines.map((l) => <li key={l}>{l}</li>)}</ul></div>
      </div>
    </Sheet>
  );
}

/** The question before a tag leaves the list. */
function RemoveCard({ rule, on, known, shut, back, go }: { rule: TagRule; on: number; known: boolean; shut: (o: boolean) => void; back: () => void; go: () => void }) {
  return (
    <Sheet open onOpenChange={shut} title={`Remove ${rule.key} from the list?`} whole footer={<ButtonRow end><Button onClick={back}>Back</Button><Button variant="primary" onClick={go}>Remove {rule.key} from the list</Button></ButtonRow>}>
      <div className="flex flex-col gap-2">
        <p>Forms stop offering it. Nothing in AWS changes.</p>
        {known && <p>{on ? `${plural(on, "thing")} ${verb(on, "has", "have")} this tag now. ${verb(on, "It keeps", "They keep")} it, and you can remove it from each one yourself.` : "Nothing in AWS has this tag."}</p>}
        {on > 0 && <p>You can bring it back later with Bring in tags from AWS.</p>}
      </div>
    </Sheet>
  );
}

const AT_ONCE = 50;
/** Things, each with the button that opens its tool's form for its tags. */
function ThingRows({ list, tag, open }: { list: Found[]; tag: string; open: (t: Found) => void }) {
  const [most, setMost] = useState(AT_ONCE);
  return (
    <>
      <ul className="mt-1">
        {list.slice(0, most).map((t) => (
          <li key={`${t.tool} ${t.id}`} className="flex items-center justify-between gap-3 border-b border-line py-2 text-[13px]">
            <span className="min-w-0 [overflow-wrap:anywhere]">{t.name}<span className="block text-caption text-muted">{t.toolName}{t.tags[tag] ? `, ${t.tags[tag]}` : ""}</span></span>
            <Button size="sm" aria-label={`Open ${t.name}`} onClick={() => open(t)}>Open</Button>
          </li>
        ))}
      </ul>
      {list.length > most && <Button size="sm" className="mt-2" onClick={() => setMost(most + AT_ONCE)}>Show more ({list.length - most})</Button>}
    </>
  );
}

/** Which things in AWS carry a tag, which miss it and which have a value that is not on the list. */
function ThingsCard({ rule, all, open, shut, foot }: { rule: TagRule; all: Found[]; open: (t: Found) => void; shut: (o: boolean) => void; foot: ReactNode }) {
  const k = rule.key, on = all.filter((t) => has(t, k)), missing = rule.rule === "required" ? all.filter((t) => !has(t, k)) : [];
  const off = k === "Owner" || anyValue(rule) ? [] : on.filter((t) => t.tags[k] && !rule.values.includes(t.tags[k])), rest = on.filter((t) => !off.includes(t));
  const part = (title: string, list: Found[], line?: string) => list.length > 0 && <section><h3 className="font-medium">{title}</h3>{line && <p className="text-caption text-muted">{line}</p>}<ThingRows list={list} tag={k} open={open} /></section>;
  return (
    <Sheet open onOpenChange={shut} title={k} footer={<div className="flex justify-end"><Dialog.Close asChild><Button>Close</Button></Dialog.Close></div>}>
      <div className="flex flex-col gap-4">
        {part(`${missing.length} without ${k}`, missing, "They keep working. Open one to add the tag.")}
        {part(`${off.length} with a value that's no longer on the list`, off)}
        {part(`${rest.length} with ${k}`, rest)}
        {!missing.length && !on.length && <p>Nothing in AWS has this tag yet.</p>}
      </div>
      {foot}
    </Sheet>
  );
}

/** Tags that are used in AWS and not on the list yet, to pick from. */
function BringCard({ rules, tools, shut, add, show }: { rules: TagRule[]; tools: ToolTags[]; shut: (o: boolean) => void; add: (keys: string[]) => void; show: (key: string) => void }) {
  const [words, setWords] = useState(""), [picked, setPicked] = useState<string[]>([]);
  const names = rules.map((r) => r.key);
  const found = useMemo(() => [...new Set(tools.flatMap((t) => t.tags.map((x) => x.key)))].filter((k) => !names.includes(k) && !isOwn(k) && !/^aws:/i.test(k))
    .map((key) => ({ key, ...usedOf(tools, key), like: looksLike(key, names), from: tools.filter((t) => t.tags.some((x) => x.key === key)).map((t) => t.name) }))
    .sort((a, b) => b.on - a.on), [tools, rules]); // eslint-disable-line react-hooks/exhaustive-deps
  const want = words.trim().toLowerCase(), hits = found.filter((f) => `${f.key} ${[...f.counts.keys()].join(" ")}`.toLowerCase().includes(want));
  const info = (f: (typeof found)[number]) => {
    const values = [...f.counts.keys()].filter(Boolean).sort();
    return `On ${plural(f.on, "thing")} in ${f.from.join(", ")}.${values.length ? ` Values: ${values.slice(0, 12).join(", ")}${values.length > 12 ? ` and ${values.length - 12} more` : ""}` : ""}`;
  };
  const good = hits.filter((f) => !f.like), odd = hits.filter((f) => f.like), read = readAt(tools);
  return (
    <Sheet open onOpenChange={shut} title="Bring in tags from AWS" footer={(
      <div className="flex justify-end gap-2"><Dialog.Close asChild><Button>{found.length ? "Cancel" : "Close"}</Button></Dialog.Close>
        {found.some((f) => !f.like) && <Button variant="primary" disabled={!picked.length} onClick={() => add(picked)}>{picked.length ? `Add ${plural(picked.length, "tag")}` : "Add to the list"}</Button>}</div>)}>
      <div className="flex flex-col gap-3">
        <p>These tags are already used in AWS, but aren't on your list. Pick the ones people should be able to use.</p>
        {found.length > 0 && <input type="text" className={inputClass(false)} placeholder="Search" aria-label="Search the tags found" autoComplete="off" value={words} onChange={(e) => setWords(e.target.value)} />}
        {good.length > 0 && <ul>{good.map((f) => (
          <li key={f.key} className="border-b border-line"><label className="flex cursor-pointer gap-3 py-2.5 text-[13px]">
            <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-accent-solid" checked={picked.includes(f.key)} onChange={(e) => setPicked(e.target.checked ? [...picked, f.key] : picked.filter((k) => k !== f.key))} />
            <span className="min-w-0 [overflow-wrap:anywhere]"><span className="font-medium">{f.key}</span><span className="block text-caption text-muted">{info(f)}</span></span></label></li>))}</ul>}
        {odd.length > 0 && <section><h3 className="font-medium">Spelled differently from your list</h3><ul>{odd.map((f) => (
          <li key={f.key} className="flex items-start justify-between gap-3 border-b border-line py-2.5 text-[13px]"><span className="min-w-0 [overflow-wrap:anywhere]"><span className="font-medium">{f.key}</span><span className="block text-caption text-muted">Looks like {f.like}. {info(f)}</span></span>
            <Button size="sm" aria-label={`Show what has ${f.key}`} onClick={() => show(f.key)}>Show</Button></li>))}</ul></section>}
        {!hits.length && <p>{found.length ? "No tag has those words." : tools.length ? "Every tag in AWS is already on your list." : "None of your tools has read tags in AWS yet."}</p>}
        {tools.length > 0 && <p className="text-caption text-muted">Found in {listed(tools.map((t) => t.name))}{read && `, ${read}`}. Tags Tidewater adds by itself are left out.</p>}
      </div>
    </Sheet>
  );
}

/** The tool's own form for one thing's tags, with its plan and its yes, as on the tool's pages. */
function ThingForm({ thing, changed }: { thing: Found; changed: () => void }) {
  const actions = usePluginActions(thing.tool, changed), opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    actions.openForm(thing.name, `/v1/forms/tags?id=${encodeURIComponent(thing.id)}`);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <>{actions.panel}</>;
}
