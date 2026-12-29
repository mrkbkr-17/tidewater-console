import { useState, type ReactNode } from "react";
import { Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { inputClass } from "@/components/blocks/form-kit";
import { fold } from "@/components/blocks/list-search";
import { Loading, PageHead, Problem } from "@/components/blocks/page-head";
import { ReadProblem, useFailure } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { ButtonRow } from "@/components/ui/button-row";
import { Card, CardTitle } from "@/components/ui/card";
import { CopyBox } from "@/components/ui/copy-box";
import { FoldedText } from "@/components/ui/folded";
import { Labels } from "@/components/ui/labels";
import { Sheet } from "@/components/ui/sheet";
import { postJson } from "@/lib/api";
import { clock, day } from "@/lib/format";
import { useMe } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { W } from "@/pages/first-run/words";
import { accountFirst, useOrder } from "@/pages/setup/order/state";
import { E } from "@/pages/setup/order/words";
import { TO_SIGN_IN, usePress } from "@/pages/sign-in/state";
import { useToast } from "@/shell/toast";
import { CheckAdmins, InAws, useTyped } from "./GroupPages";
import { CHECK, HOME, IN_AWS, TO, useAgain, usePeople, type Group, type PeopleDoc, type Person } from "./state";
import { firstName, P } from "./words";

// Settings > People: the AWS group for admins, who is in it, and the admin account. Who may do what is the server's to say
// (tidewater_console/people.py); this page only shows it. The pages under it are in GroupPages.tsx.

type Open = { card: "person"; person: Person } | { card: "change" };
/** Names on the left, values on the right; under each other on a phone. */
const TWO = "grid gap-x-3.5 gap-y-1.5 sm:grid-cols-[auto_minmax(0,1fr)]";

/** "Today, 08:40", "Yesterday", "Dec 12", from seconds. */
export function lastWords(last: number | null, now = Date.now()): string {
  if (last === null) return P.list.never;
  const at = last * 1000, then = new Date(at).toDateString(), before = new Date(now);
  if (then === before.toDateString()) return `${P.list.today}, ${clock(at)}`;
  before.setDate(before.getDate() - 1);
  return then === before.toDateString() ? P.list.yesterday : day(at, now);
}

/** Whether a person is in the group for admins, in words. */
export function groupWords(p: Pick<Person, "in" | "gone">): string {
  if (!p.gone && !p.in) return P.notKnown;
  return !p.gone && p.in?.includes("admins") ? P.list.admins : P.list.gone;
}

/** Facts in two columns. */
const Rows = ({ rows }: { rows: (readonly [string, ReactNode])[] }) => (
  <Labels look="columns" className={TWO} rows={rows} />
);

/** The group for admins: its name in AWS, how many people, and how to change it. */
function GroupCard({ group, change }: { group: Group; change: () => void }) {
  const G = P.group;
  return (
    <div data-setting="groups"><Card>
      <CardTitle>{G.title}</CardTitle>
      <p className="mt-2">{G.line}</p>
      <div className="my-3.5"><Rows rows={[[G.aws, group.name], [G.people, group.people ?? P.notKnown]]} /></div>
      <Button onClick={change}>{G.change}</Button>
    </Card></div>
  );
}

const ROW = "grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-1 py-3 text-start md:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_minmax(0,1fr)] md:gap-2.5";

/** All people, to search and to narrow to the admins. */
function Everyone({ doc, open }: { doc: PeopleDoc; open: (o: Open) => void }) {
  const [find, setFind] = useState("");
  const [only, setOnly] = useState(false);
  const L = P.list;
  const shown = doc.people.filter((p) => fold(p.name).includes(fold(find.trim())) && (!only || (!p.gone && p.in?.includes("admins"))));
  return (
    <Card>
      <CardTitle>{L.title}</CardTitle>
      <div className="mt-2 flex flex-wrap gap-2.5">
        <input type="search" aria-label={L.find} placeholder={L.find} value={find} onChange={(e) => setFind(e.target.value)} className={cn(inputClass(false), "min-w-0 flex-[1_1_200px]")} />
        {doc.mode === "aws" && <select aria-label={L.show} value={only ? "admins" : ""} onChange={(e) => setOnly(e.target.value === "admins")} className={cn(inputClass(false), "w-auto")}>
          <option value="">{L.title}</option><option value="admins">{L.admins}</option>
        </select>}
      </div>
      <div aria-hidden className={cn(ROW, "mt-2.5 text-[12.5px] text-muted max-md:hidden")}><span>{L.name}</span><span>{L.group}</span><span>{L.last}</span></div>
      {shown.length ? (
        <ul aria-label={L.title} className="max-md:mt-2.5">
          {shown.map((p) => (
            <li key={p.id} className="border-t border-line">
              <button type="button" onClick={() => open({ card: "person", person: p })} className={cn(ROW, "touch-44 hover:bg-panel-2")}>
                <span className="min-w-0 font-semibold max-md:col-span-2 [overflow-wrap:anywhere]">{p.name}</span>
                <span className={cn("min-w-0 [overflow-wrap:anywhere]", (p.gone || !p.in) && "text-muted")}>{groupWords(p)}</span>
                <span className="text-muted">{p.me ? L.now : lastWords(p.last)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="mt-3.5 text-muted">{L.none}</p>}
      <p role="status" className="mt-3.5 text-caption text-muted">{L.count(shown.length)}</p>
    </Card>
  );
}

/** The admin account, and how to get its recovery code. */
function AdminAccount() {
  const A = P.account;
  return (
    <Card>
      <CardTitle>{A.title}</CardTitle>
      <p className="mt-2">{A.line}</p>
      <div className="mt-3.5"><FoldedText title={A.how} summary="py-1 text-accent" body="mt-2 flex flex-col gap-3">
        <p>{A.leaving}</p><p>{A.run}</p><CopyBox text={A.command} /></FoldedText></div>
    </Card>
  );
}

// ---------------------------------------------------------------- the cards over the page

/** One person: what they may open and why, and "Sign out now". */
function PersonCard({ p, doc, close }: { p: Person; doc: PeopleDoc; close: () => void }) {
  const first = firstName(p.name);
  const go = useNavigate();
  const again = useAgain();
  const toast = useToast();
  const { busy, problem, press } = usePress();
  const W = P.person;
  const signOut = () => press(async () => {
    await postJson("/api/v1/people/sign-out", { person: p.id });
    toast(W.signedOut(first), "ok");
    close();
    await again();
  });
  const when = p.me ? P.list.now : lastWords(p.last);
  const admins = doc.groups.find((g) => !p.gone && p.in?.includes(g.id));
  return (
    <Sheet open onOpenChange={(o) => !o && close()} title={p.name}>
      <div className="flex flex-col gap-3.5">
        <p>{p.last === null && !p.me ? W.never : W.last(when.replace(/^[NTY]/, (c) => c.toLowerCase()))}</p>
        {admins ? <Rows rows={[[W.admin[0], W.admin[1](admins.name)]]} /> : <p>{groupWords(p)}</p>}
        {doc.mode === "aws" && <p className="text-muted">{W.change(first)}</p>}
        {problem != null && <Problem error={problem} />}
        <div className="flex flex-wrap gap-2">
          {p.signed_in && <Button disabled={busy} onClick={() => void signOut()}>{W.signOut}</Button>}
          {doc.mode === "aws" && <Button onClick={() => go(IN_AWS)}>{W.inAws}</Button>}
        </div>
      </div>
    </Sheet>
  );
}

/** Another AWS group for admins: it leads to the check first (CheckAdmins). */
function ChangeGroup({ close }: { close: () => void }) {
  const W = P.change;
  const go = useNavigate();
  const { fields, ready } = useTyped({ group: "", name: "" });
  const { busy, problem, press } = usePress();
  const next = () => {
    const t = ready();
    if (t) void press(async () => { await postJson(TO + "/admins/new", t); go(CHECK); });
  };
  return (
    <Sheet open onOpenChange={(o) => !o && close()} title={W.title} footer={(
      <ButtonRow end><Button onClick={close}>{P.cancel}</Button><Button variant="primary" disabled={busy} onClick={next}>{W.next}</Button></ButtonRow>)}>
      <div className="flex flex-col gap-3.5"><p>{W.line}</p>{fields}<p className="text-caption text-muted">{W.first}</p>{problem != null && <Problem error={problem} />}</div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- the page

const WARN = "rounded-tile bg-warn-soft px-4 py-3 text-warn [overflow-wrap:anywhere]";

/** What is wrong with the list, on top of it: it could not be read, is not whole, or has no admins. */
function Notes({ doc }: { doc: PeopleDoc }) {
  const go = useNavigate();
  const admins = doc.groups.find((g) => g.id === "admins");
  const refused = doc.read?.state === "refused" || doc.read?.state === "none";
  return (
    <>
      {doc.read && doc.read.state !== "read" && (
        <div className={WARN}>
          <b className="block font-semibold">{refused ? P.noRead.refused : P.noRead.failed}</b><p>{P.noRead.line}</p>
          {doc.read.why && <div className="mt-1"><FoldedText short title={P.noRead.why}><p className="mt-1">{doc.read.why}</p></FoldedText></div>}
        </div>
      )}
      {doc.cut && <p className={WARN}>{P.notWhole}</p>}
      {admins?.people === 0 && (
        <div className={WARN}><b className="block font-semibold">{P.empty.title(admins.name)}</b><p>{P.empty.line}</p>
          <Button className="mt-2.5" onClick={() => go(IN_AWS)}>{P.empty.button}</Button></div>
      )}
    </>
  );
}

/** Only the admin account can sign in. While the first setup is on its way, the button leads to where it stands: the account comes before AWS sign-in. */
function Alone() {
  const go = useNavigate(), order = useOrder(), first = accountFirst(order), last = order.open && order.place === "aws";
  return (
    <div className="rounded-tile bg-panel-2 px-4 py-3"><b className="block font-semibold">{P.alone.title}</b><p>{P.alone.line}{first && " " + E.first}</p>
      <Button variant="primary" className="mt-2.5" disabled={!order.ready} onClick={() => go(first ? "/first-run" : last ? TO_SIGN_IN : "/sign-in/choose")}>{first ? W.left.go : P.alone.button}</Button></div>
  );
}

/** The page, with the card that is open. */
function List() {
  const q = usePeople();
  const failure = useFailure("people-list", q);
  const go = useNavigate();
  const [open, setOpen] = useState<Open | null>(null);
  const doc = q.data;
  const head = <PageHead title={P.title} pills={false} sub={doc && doc.mode !== "aws" ? P.subAlone : P.sub} beside
    actions={doc?.mode === "aws" && <Button onClick={() => go(IN_AWS)}>{P.add}</Button>} />;
  if (!doc) return <>{head}{failure ? <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} /> : <Loading what={P.loading} />}</>;
  if (doc.mode === "password") {
    return (
      <>
        {head}
        <Alone />
        <Card><Rows rows={P.alone.rows.map(([k, v]) => [k, v] as const)} /></Card>
        <AdminAccount />
      </>
    );
  }
  const admins = doc.groups.find((g) => g.id === "admins");
  const close = () => setOpen(null);
  return (
    <>
      {head}
      {doc.mode === "file" ? <p className="rounded-tile bg-panel-2 px-4 py-3"><b className="font-semibold">{P.file[0]}</b> {P.file[1]}</p> : (
        <><Notes doc={doc} />
          {admins && <GroupCard group={admins} change={() => setOpen({ card: "change" })} />}</>
      )}
      <Everyone doc={doc} open={setOpen} />
      {doc.mode === "aws" && <AdminAccount />}
      {open?.card === "person" && <PersonCard p={open.person} doc={doc} close={close} />}
      {open?.card === "change" && <ChangeGroup close={close} />}
    </>
  );
}

/** Settings > People and the pages under it, for the console's admins. */
export function PeoplePage() {
  const me = useMe();
  if (!me.data) return <Loading />;
  if (me.data.sample) return <div className="flex flex-col gap-5"><PageHead title={P.title} pills={false} sub={P.subAlone} /><Card><p>{P.inSample}</p></Card></div>;
  return (
    <Routes>
      <Route index element={<div className="flex flex-col gap-5"><List /></div>} />
      <Route path="in-aws" element={<InAws />} />
      <Route path="check" element={<CheckAdmins />} />
      <Route path="*" element={<Navigate to={HOME} replace />} />
    </Routes>
  );
}
