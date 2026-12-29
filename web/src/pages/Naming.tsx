import * as Dialog from "@radix-ui/react-dialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Type } from "lucide-react";
import { useMemo, useState } from "react";
import { DraftNote } from "@/components/blocks/draft-note";
import { Field, inputClass } from "@/components/blocks/form-kit";
import { NoData } from "@/components/blocks/no-data";
import { Loading, PageHead, Problem } from "@/components/blocks/page-head";
import { ReadProblem, useFailure } from "@/components/blocks/tool-read";
import { untilRead } from "@/lib/busy";
import { ListCard, Table } from "@/components/blocks/tiles";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { StatusPill } from "@/components/ui/status-pill";
import { ApiError, getJson, putJson } from "@/lib/api";
import { listed } from "@/lib/format";
import { LOST_SAVE, lostWords, NOT_SAVED, unsure, useLostSave } from "@/lib/lost";
import { forgetDraft, keptDraft, MOVED_WORDS, useDraft, useHere } from "@/lib/drafts";
import { focusWrong } from "@/lib/focus";
import { useOnce } from "@/lib/once";
import { isTeam, useMe } from "@/lib/queries";
import { sendTabEvent } from "@/lib/tabs";
import { useToast } from "@/shell/toast";

/** One service's naming pattern (the file every Tidewater tool reads; the toolkit's naming module). */
export interface NamingService {
  service: string; label: string; pattern: string; default: string; source: "file" | "tool";
  fields: string[]; chars: string; max: number; help: string; examples: { project: string; personal: string };
  /** The row's name and the line under it; `label` is one of them, for use inside a sentence. */
  title?: string; line?: string;
}
/** A pattern a tool keeps in its own settings: shown here, never changed here. Null: the console cannot read it. */
export interface ShownOnly { service: string; title: string; line: string; pattern: string | null; examples: { project: string; personal: string } | null }
export interface NamingDoc { file: string; exists: boolean; base: string; problem: string | null; services: NamingService[]; saved?: boolean;
  /** Tables in the file for services this console does not know: another tool's, kept as they are. */
  others?: string[]; shown_only?: ShownOnly[] }

const PATH = "/api/v1/settings/naming";
const useNaming = (enabled: boolean) => useQuery({ queryKey: ["naming"], enabled, queryFn: () => getJson<NamingDoc>(PATH),
  refetchInterval: untilRead });

/** Made-up parts for the live examples in the card (the server's examples use the same ones). */
const EXAMPLE: Record<string, string> = { environment: "dev", region: "us-east-1", region_short: "use1", code: "a7f3",
  account: "111122223333", purpose: "exports", owner: "ana-ruiz" };
const TEXT = new Set(["scope", "project", "owner", "environment", "purpose"]);
const titleOf = (s: NamingService) => s.title || s.label + "s";
const PART_WORDS: Record<string, string> = { scope: "project, or your short name", project: "project", owner: "owner",
  environment: "environment", region: "region", region_short: "short region", code: "random code", account: "account", purpose: "purpose word" };

/** The name a pattern gives for made-up parts, as the service writes it (- for S3, _ for Redshift). */
export function exampleName(svc: NamingService, pattern: string, who: string): string {
  const sep = svc.service === "s3" ? "-" : "_";
  return pattern.replace(/{([a-z_]+)}/g, (_m, key: string) => {
    const v = key === "scope" || key === "project" ? who : EXAMPLE[key] ?? key;
    if (!TEXT.has(key)) return v;
    return v.toLowerCase().replace(/[^a-z0-9]+/g, sep).split(sep).filter(Boolean).join(sep);
  });
}

/** Words for the made-up parts in the card's examples, naming only the parts the pattern uses (a Redshift pattern
 *  without {region} or {code} says nothing about them). */
export function exampleCaption(pattern: string): string {
  const used = new Set([...pattern.matchAll(/{([a-z_]+)}/g)].map((m) => m[1]));
  const who = used.has("scope") || used.has("project") ? "Project crm, and Personal for ana-ruiz" : "";
  const bits: string[] = [];
  if (used.has("owner")) bits.push("owner ana-ruiz");
  if (used.has("environment")) bits.push(EXAMPLE.environment);
  if (used.has("region") || used.has("region_short")) bits.push(EXAMPLE.region);
  if (used.has("account")) bits.push("account " + EXAMPLE.account);
  if (used.has("purpose")) bits.push("purpose " + EXAMPLE.purpose);
  if (used.has("code")) bits.push("a made-up code");
  const rest = listed(bits);
  const text = [who, rest].filter(Boolean).join("; ");
  return text ? text + "." : "";
}

/** A row's name, with what it is for under it. */
const RowName = ({ title, line }: { title: string; line?: string }) => (
  <div className="min-w-0 lg:max-w-[270px]">
    <div className="font-medium">{title}</div>
    {line && <div className="mt-0.5 text-caption text-muted">{line}</div>}
  </div>
);

/**
 * Settings > Naming (console team): how every Tidewater tool names what it makes. One rule (who it is for, the
 * environment, and where the service needs them the short region and a random code), one pattern per service:
 * S3 buckets and table buckets (crm-dev-use1-a7f3) and Redshift schemas (crm_dev). S3's access points have a row without
 * Edit, when S3 says how it names them: that pattern is in S3's own settings. The server sends only the services whose tool is
 * plugged into this console, so a console with the S3 tool alone has one row. Edits happen in a pop-up card and are saved
 * straight away to the one file the tools read. Things already made keep their names.
 */
export function NamingPage() {
  const me = useMe();
  const team = isTeam(me.data);
  const q = useNaming(team);
  const qc = useQueryClient();
  const toast = useToast();
  // The service and its pattern as they were when the card opened: another tab may save while it is open.
  const [editing, setEditing] = useState<{ service: string; was: string } | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [back, setBack] = useState(false);
  const [moved, setMoved] = useState("");
  const here = useHere();
  const typedSoFar = useMemo(() => ({ was: editing?.was ?? "", draft }), [editing, draft]);
  useDraft(editing && `naming ${editing.service}`, typedSoFar, !!editing && draft !== editing.was);

  const save = useMutation({
    mutationFn: ({ patterns, base }: { patterns: Record<string, string>; base: string }) => putJson<NamingDoc>(PATH, { patterns, base }),
    onSuccess: (doc) => { qc.setQueryData(["naming"], doc); tellTabs(); },
  });
  const tellTabs = () => sendTabEvent({ kind: "settings", area: "naming" });
  const once = useOnce();
  const { lost, turn, failed, setFailed, looking, look, fresh } = useLostSave<string, NamingDoc>(q);

  const failure = useFailure("naming", q);

  if (me.isLoading) return <Loading what="the naming rule" />;
  if (!q.data) return failure ? <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} /> : <Loading what="the naming rule" />;
  const doc = q.data;

  const svc = editing ? doc.services.find((s) => s.service === editing.service) : undefined;
  const own = (s: NamingService) => (s.source === "file" ? s.pattern : "");
  const open = (s: NamingService) => {
    const before = keptDraft<{ was: string; draft: string }>(`naming ${s.service}`);
    setDraft(before ? before.draft : own(s));
    setBack(!!before); setMoved("");
    setError(undefined);
    fresh();
    setEditing({ service: s.service, was: before ? before.was : own(s) });
  };
  const close = () => { forgetDraft(editing && `naming ${editing.service}`); setEditing(null); fresh(); };
  /** Says so when the pattern is no longer the one the card opened with; what was typed stays. */
  const changed = (now: NamingDoc, was: string): boolean => {
    const there = now.services.find((s) => s.service === editing?.service);
    if (!there || !editing || own(there) === was) return false;
    setEditing({ service: there.service, was: own(there) });
    setDraft((d) => (d === was ? own(there) : d));
    setMoved(MOVED_WORDS);
    return true;
  };
  const submit = async () => {
    if (!svc || !editing) return;
    setError(undefined); setFailed("");
    const from = document.activeElement;
    const card = turn.current;
    const typed = draft.trim();
    const done = () => {
      toast(typed ? "Saved. New " + svc.label.toLowerCase() + " names follow " + typed + "."
        : "Saved. " + svc.label + " names follow the tool's own setting again.", "ok");
      if (card === turn.current) close();
    };
    const patternIn = (now: NamingDoc) => { const s = now.services.find((x) => x.service === svc.service); return s && own(s); };
    let { was } = editing;
    let on = doc;
    if (lost.current !== null) {
      // The last Save was never answered: what it did comes first.
      const now = await look();
      if (card !== turn.current) return;
      if (!now) { setFailed(LOST_SAVE); return; }
      const there = patternIn(now);
      if (there === typed) { tellTabs(); done(); return; }
      if (there === lost.current) { was = there; setEditing({ service: svc.service, was }); }
      on = now;
      lost.current = null;
    }
    if (changed(on, was)) return;
    setMoved("");
    const patterns: Record<string, string> = {};
    for (const s of on.services) if (s.source === "file") patterns[s.service] = s.pattern;
    patterns[svc.service] = typed;
    try {
      await save.mutateAsync({ patterns, base: on.base });
      done();
    } catch (e) {
      if (unsure(e)) {
        if (card === turn.current) lost.current = typed;
        const now = await look();
        if (now && patternIn(now) === typed) { tellTabs(); done(); return; }
        const words = now ? NOT_SAVED : lostWords(e);
        if (here.current && card === turn.current) setFailed(words);
        else toast(words, "crit");
      } else if (e instanceof ApiError && e.status === 409) {
        toast(e.message, "crit");
        const now = (await q.refetch()).data;
        if (now && !changed(now, was)) setMoved(MOVED_WORDS);
      } else if (e instanceof ApiError) {
        const words = e.fields["patterns." + svc.service] || e.message;
        if (here.current) { setError(words); focusWrong(["naming-pattern"], from); }
        else toast(words, "crit");
      } else {
        toast(e instanceof Error && e.message ? e.message : "Could not save the naming rule.", "crit");
      }
    }
  };

  const shown = svc ? (draft.trim() || svc.default) : "";
  const card = svc && (
    <Sheet open onOpenChange={(o) => !o && close()} title={"Naming: " + titleOf(svc)}
      icon={<Type className="size-4 text-accent" aria-hidden />}
      footer={(
        <div className="flex flex-wrap items-center gap-2">
          {/* Beside the buttons, so it is in sight on a long card too. */}
          {failed && <div className="basis-full"><Problem error={new Error(failed)} /></div>}
          <span className="flex-1" />
          <Dialog.Close asChild><Button>Cancel</Button></Dialog.Close>
          <Button variant="primary" disabled={save.isPending || looking} onClick={() => once(submit, String(turn.current))}>{looking ? "Checking…" : save.isPending ? "Saving…" : "Save"}</Button>
        </div>
      )}>
      <div className="flex flex-col gap-4">
        <DraftNote back={back} moved={moved} />
        <div className="rounded-card border border-line px-4 py-3" aria-live="polite">
          <p className="text-caption text-muted">New names will look like</p>
          <p className="mt-1 font-mono text-[15px]" data-testid="example-project">{exampleName(svc, shown, "crm")}</p>
          <p className="font-mono text-[15px] text-muted" data-testid="example-personal">{exampleName(svc, shown, "ana-ruiz")}</p>
          {exampleCaption(shown) && <p className="mt-1 text-caption text-muted" data-testid="example-caption">{exampleCaption(shown)}</p>}
        </div>
        <Field label="Pattern" id="naming-pattern" error={error}
          help={"Empty: the tool's own setting (default " + svc.default + "). " + svc.help}>
          <input id="naming-pattern" className={inputClass(!!error) + " font-mono text-[13px]"} value={draft} data-initial-focus
            placeholder={svc.default} aria-invalid={!!error} aria-describedby={error ? "naming-pattern-err" : "naming-pattern-help"}
            onChange={(e) => { setDraft(e.target.value); setError(undefined); }} />
        </Field>
        <div>
          <p className="text-caption text-muted">Parts (press to add)</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {svc.fields.map((f) => (
              <button key={f} type="button" title={PART_WORDS[f] || f}
                className="rounded-full border border-line px-2.5 py-0.5 font-mono text-[12px] text-muted hover:border-accent hover:text-fg"
                onClick={() => { setDraft((d) => (d ? d + (svc.service === "s3" ? "-" : "_") : "") + "{" + f + "}"); setError(undefined); }}>{"{" + f + "}"}</button>
            ))}
          </div>
          <p className="mt-2 text-caption text-muted">{svc.label} names use {svc.chars}; at most {svc.max} characters.</p>
        </div>
      </div>
    </Sheet>
  );

  const row = (s: NamingService) => (
    <tr key={s.service} role="row">
      <td role="cell" data-sort={titleOf(s)}><RowName title={titleOf(s)} line={s.line} /></td>
      <td role="cell" data-label="Pattern" className="font-mono text-[12.5px]">{s.pattern}</td>
      <td role="cell" data-label="Project" className="font-mono text-[12.5px]">{s.examples.project}</td>
      <td role="cell" data-label="Personal" className="font-mono text-[12.5px] text-muted">{s.examples.personal}</td>
      <td role="cell" data-label="From" className="whitespace-nowrap"><StatusPill tone={s.source === "file" ? "info" : "muted"}>{s.source === "file" ? "Set here" : "Tool's own"}</StatusPill></td>
      <td role="cell" className="text-end"><Button size="sm" aria-label={"Edit " + s.label} onClick={() => open(s)}>Edit</Button></td>
    </tr>
  );
  const points = (doc.shown_only ?? []).map((s) => (
    <tr key={s.service} role="row">
      <td role="cell" data-sort={s.title}><RowName title={s.title} line={s.line} /></td>
      <td role="cell" data-label="Pattern" className="font-mono text-[12.5px]">{s.pattern}</td>
      <td role="cell" data-label="Project" className="font-mono text-[12.5px]">{s.examples?.project}</td>
      <td role="cell" data-label="Personal" className="font-mono text-[12.5px] text-muted">{s.examples?.personal}</td>
      <td role="cell" data-label="From" className="whitespace-nowrap"><StatusPill tone="muted">Tool's own</StatusPill></td>
      <td role="cell" />
    </tr>
  ));
  // S3's access points stand right under its buckets.
  const first = doc.services.filter((s) => s.service === "s3").map(row), rest = doc.services.filter((s) => s.service !== "s3").map(row);

  return (
    <div className="flex flex-col gap-5">
      <PageHead title="Naming" sub="How every Tidewater tool names what it makes: who it is for, the environment, and where needed the region and a random code. Things already made keep their names." />
      {doc.problem && <div role="alert" className="rounded-card border border-crit/40 bg-crit-soft px-[18px] py-3 text-[13px] text-crit">{doc.problem}</div>}
      <ListCard setting="naming-patterns" title="Naming patterns" sub="One rule, written each service's way. {scope} is the project, or the person's short name for Personal. Saved straight away; each tool uses it for its next name.">
        {!doc.services.length ? <NoData className="px-[18px] pb-4 pt-0" why="No service has a naming pattern to show." next={doc.problem ? "Put right the problem above first." : "Nothing to do: a pattern shows here once a tool names things by it."} /> : <Table head={["Service", "Pattern", "Project", "Personal", "From", ""]} label="Naming patterns" fold sortId="settings-naming">
          {[...first, ...points, ...rest]}
        </Table>}
        <p className="border-t border-line px-[18px] py-2.5 text-caption text-muted">
          {doc.exists ? "Kept in " : "Nothing saved yet; your first save starts "}<span className="font-mono">{doc.file}</span>
          {!!doc.others?.length && <span className="mt-0.5 block [overflow-wrap:anywhere]">Also in it, for tools this console does not know: <span className="font-mono">{doc.others.join(", ")}</span>. Kept as it is.</span>}
        </p>
      </ListCard>
      {card}
    </div>
  );
}
