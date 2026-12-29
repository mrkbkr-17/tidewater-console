import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState, type ReactNode } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Field, inputClass } from "@/components/blocks/form-kit";
import { Loading, Problem } from "@/components/blocks/page-head";
import { ReadProblem, useFailure } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { getJson, postJson } from "@/lib/api";
import { isLongId } from "@/lib/group-names";
import { cn } from "@/lib/utils";
import { Acts, Labelled, Said } from "@/pages/sign-in/parts";
import { InAccount, Steps } from "@/pages/sign-in/setup-parts";
import { IDC, W } from "@/pages/sign-in/setup-words";
import { usePress } from "@/pages/sign-in/state";
import { OpenPage } from "@/pages/setup/aws/AwsSteps";
import { Folded } from "@/pages/setup/tools/parts";
import { useToast } from "@/shell/toast";
import { HOME, TO, useAgain, usePeople, type NewAdmins, type PeopleDoc } from "./state";
import { P } from "./words";

// The pages under Settings > People: adding or removing someone in AWS, and the check before another group is for admins.
// Everything done in AWS is done by the person; the console only keeps which group it is.

/** A group as the person typed it: AWS's Group ID and its name. */
export interface Typed { group: string; name: string }

/** The frame of these pages. */
function Page({ title, lead, children }: { title: string; lead?: string; children: ReactNode }) {
  return (
    <div className="flex max-w-[760px] flex-col gap-4">
      <div><h1 className="page-title text-title">{title}</h1>{lead && <p className="page-sub mt-1 text-muted">{lead}</p>}</div>
      {children}
    </div>
  );
}

/** aside: the page's other list, for another task. Its button is never the blue one. */
const openIdc = (line?: string, aside = false): [string, string | undefined, undefined, ReactNode] => [W.idc.step, line, undefined,
  <div key="idc" className="mt-2"><OpenPage href={IDC} words={W.idc.open} aside={aside} /></div>];

/** The group's ID and name, and what is wrong with them: said when the person goes on, not while they type. */
export function useTyped(start: Typed, refused = "", words = { wrong: P.wrongId, empty: P.wrongId }) {
  const [typed, setTyped] = useState(start);
  const [wrong, setWrong] = useState({ group: refused, name: "" });
  const id = useId();
  const change = (more: Partial<Typed>) => { setTyped({ ...typed, ...more }); setWrong({ group: "group" in more ? "" : wrong.group, name: "name" in more ? "" : wrong.name }); };
  const fields = (
    <div className="flex flex-col gap-3">
      {([["group", P.id], ["name", P.name]] as const).map(([k, label]) => (
        <Field key={k} id={id + k} label={label} error={wrong[k]}>
          <input id={id + k} value={typed[k]} autoComplete="off" spellCheck={false} aria-invalid={!!wrong[k] || undefined} aria-describedby={wrong[k] ? `${id + k}-err` : undefined}
            className={cn(inputClass(!!wrong[k]), k === "group" && "font-mono")} onChange={(e) => change({ [k]: e.target.value })} />
        </Field>
      ))}
    </div>
  );
  /** The two as they are sent, or null when something is wrong with them. */
  const ready = (): Typed | null => {
    const t = { group: typed.group.trim(), name: typed.name.trim() };
    const w = { group: isLongId(t.group) ? "" : t.group ? words.wrong : words.empty, name: !t.name || isLongId(t.name) ? P.wrongName : "" };
    setWrong(w);
    if (w.group || w.name) document.getElementById(id + (w.group ? "group" : "name"))?.focus();
    return w.group || w.name ? null : t;
  };
  /** The server's no to the ID, said at its box. */
  const refuse = (said: string) => { setWrong({ group: said, name: "" }); document.getElementById(id + "group")?.focus(); };
  return { typed, fields, ready, refuse };
}

/** The list the page needs, or what to show instead of the page. */
function useDoc(): { doc?: PeopleDoc; asking: boolean; instead: ReactNode } {
  const q = usePeople();
  const failure = useFailure("people-list", q);
  return { doc: q.data, asking: q.isFetching, instead: q.data ? null : failure ? <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} /> : <Loading what={P.loading} /> };
}

/** How to add somebody to a group, or remove them, in AWS. */
export function InAws() {
  const A = P.inaws;
  const go = useNavigate();
  const { doc, instead } = useDoc();
  if (!doc) return instead;
  if (doc.mode !== "aws" || !doc.groups.length) return <Navigate to={HOME} replace />;
  const group = doc.groups[0];
  const open: [string, undefined, string] = [A.group, undefined, group.name];
  return (
    <Page title={A.title} lead={A.lead}>
      <Labelled label={A.addTitle}><InAccount /><Steps rows={[openIdc(), open, [A.add[0], A.add[1]], [A.again[0], A.again[1]]]} /></Labelled>
      <Labelled label={A.removeTitle}><Steps rows={[openIdc(W.idc.already, true), open, [A.remove], [A.hurry(doc.minutes)[0], A.hurry(doc.minutes)[1]]]} /></Labelled>
      <Folded title={A.elsewhere}><p>{A.elsewhereLine}</p></Folded>
      <Acts><Button onClick={() => go(HOME)}>{P.backTo}</Button></Acts>
    </Page>
  );
}

/** Before another group is for admins: the person signs in with AWS, and only somebody who is in the new group can say yes. */
export function CheckAdmins() {
  const C = P.check;
  const go = useNavigate();
  const again = useAgain();
  const toast = useToast();
  const qc = useQueryClient();
  const key = ["people-new-admins"];
  const q = useQuery({ queryKey: key, queryFn: ({ signal }) => getJson<NewAdmins>(TO + "/admins/new", signal), staleTime: 0, gcTime: 0 });
  const failure = useFailure("people-new-admins", q);
  const { busy, problem, press } = usePress();
  const n = q.data;
  if (!n) return failure ? <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} /> : <Loading what={C.loading} />;
  if (n.state === "none") return <Navigate to={HOME} replace />;
  if (n.state === "in") {
    const use = () => press(async () => {
      await postJson(TO + "/admins", {});
      toast(C.done(n.name), "ok");
      go(HOME, { replace: true });
      qc.removeQueries({ queryKey: key });
      await again();
    });
    return (
      <div className="flex max-w-[760px] flex-col gap-4">
        <Said tone="ok" title={C.in(n.name)}>{C.inLine(n.person, n.email)}</Said>
        <Page title={C.use(n.name)} lead={P.change.line}>
          <p className="text-caption text-muted">{C.once}</p>
          {problem != null && <Problem error={problem} />}
          <Acts><Button variant="primary" disabled={busy} onClick={() => void use()}>{C.yes}</Button><Button onClick={() => go(HOME)}>{C.no}</Button></Acts>
        </Page>
      </div>
    );
  }
  const check = () => press(async () => { window.location.assign((await postJson<{ go: string }>(TO + "/admins/check", {})).go); });
  const said = { not_in: [C.notIn(n.name), C.notInLine], someone_else: [C.other(n.person), C.otherLine], failed: [C.failed, n.said], waiting: null }[n.state];
  return (
    <Page title={C.title} lead={C.lead}>
      {said && <Said tone="warn" title={said[0]} alert>{said[1]}</Said>}
      <Labelled label={C.todo}><Steps rows={C.steps.map(([a, b]) => [a, b] as const)} /></Labelled>
      {problem != null && <Problem error={problem} />}
      <Acts><Button variant="primary" disabled={busy} onClick={() => void check()}>{C.button}</Button><Button onClick={() => go(HOME)}>{P.back}</Button></Acts>
    </Page>
  );
}
