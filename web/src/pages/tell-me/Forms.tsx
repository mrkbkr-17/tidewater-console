import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { FoldedText } from "@/components/ui/folded";
import { StatusPill } from "@/components/ui/status-pill";
import { cn } from "@/lib/utils";
import { useToast } from "@/shell/toast";
import { useOnce } from "@/lib/once";
import { sendTest, useTellChange } from "./data";
import { addresses, Box, Card2, Leaves, Points, SAMPLE_NOTE, Shown } from "./parts";
import {
  dayHour, example, hour, isSample, NOTHING_TYPED, oftenText, placeProblem, PLACES, quietProblem, quietText, readsText, saysText, TEST, whereOf,
  type Choices, type Kind, type Place, type TellMe, type TestAnswer, type Typed,
} from "./words";

/** What the card was opened for: the whole setup, or one part to change. */
export type Mode = "setup" | "where" | "when" | "say" | "test";
const TITLES: Record<Mode, string> = { setup: "Set up Tell me", where: "Where messages go", when: "How often, and quiet hours", say: "What a message says", test: "Send a test" };
/** The pages of the card. took, refused and lost: how the test ended. */
type Step = "place" | "when" | "say" | "test" | "took" | "refused" | "lost";
const FIRST: Record<Mode, Step> = { setup: "place", where: "place", when: "when", say: "say", test: "test" };
const STEPS: Partial<Record<Mode, Step[]>> = { setup: ["place", "when", "say", "test"], where: ["place", "test"] };

const BOXED = "h-10 w-full min-w-0 rounded-control border border-line-2 bg-panel px-3 [@media(pointer:coarse)]:h-[46px]";
/** A question in the card. */
const Head = ({ children }: { children: ReactNode }) => <h3 className="card-label mt-1 border-t border-line pt-4 first:mt-0 first:border-0 first:pt-0">{children}</h3>;

/** One choice to pick or tick, with a line that explains it. Drawn as its page was agreed, with "Suggested" at its end, not as ui/choice-boxes.tsx. */
function Opt({ type, name, on, title, line, pick, suggested }: { type: "radio" | "checkbox"; name: string; on: boolean; title: string; line: string; pick: (on: boolean) => void; suggested?: boolean }) {
  return (
    <label className={cn("grid cursor-pointer grid-cols-[18px_minmax(0,1fr)] gap-x-2.5 rounded-tile border px-3 py-2.5", on ? "border-accent bg-accent-soft" : "border-line-2")}>
      <input type={type} name={name} checked={on} onChange={(e) => pick(e.target.checked)} className="mt-1 size-[15px] accent-accent-solid" />
      <span><b className="font-semibold">{title}</b>{suggested && <span className="ms-1.5 inline-block align-middle"><StatusPill tone="ok">Suggested</StatusPill></span>}
        <span className="block text-caption text-muted">{line}</span></span>
    </label>
  );
}

/** A list to pick one value from, with its label. */
function Pull<V extends string | number>({ label, value, all, pick }: { label: string; value: V; all: [V, string][]; pick: (v: V) => void }) {
  return (
    <label className="block text-caption font-medium">{label}
      <select className={cn(BOXED, "mt-1 text-[14px] font-normal")} value={value} onChange={(e) => { const v = all.find(([x]) => String(x) === e.target.value); if (v) pick(v[0]); }}>
        {all.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
      </select>
    </label>
  );
}
const HOURS = Array.from({ length: 24 }, (_, h): [number, string] => [h, hour(h)]);

/** How a message travels, for whoever asks. */
function How({ place, server, port, sample, plain }: { place: Place; server: string; port: string; sample: boolean; plain: boolean }) {
  const sent = sample ? "Will be sent" : "Sent";
  return (
    <FoldedText short title="Technical details" summary="text-[12px] leading-[1.4] text-muted">
      <p className="mt-2 text-caption text-muted [overflow-wrap:anywhere]">{place === "email"
        ? `${sent} by SMTP, ${plain ? "without encryption if the mail server doesn’t offer it" : "always encrypted"}, to ${server} on port ${port}. As with any email, the server also sees the time and this computer’s internet address. The words are plain text: no picture, link or file, and not the name of this computer.`
        : `${sent} by HTTPS to the address you pasted. ${PLACES[place].name} also sees the time and this computer’s internet address. The words are plain text: no picture, link or file.`}</p>
    </FoldedText>
  );
}

/**
 * The setup and each Change on the page, one step after another. What is typed (addresses, a password) lives in this card's memory and
 * goes with it. In the sample the test is shown, not sent, and nothing typed leaves the card. In a real console the test carries it to the
 * server once (data.ts, sendTest), which keeps it only when the change after the test says so.
 */
export function TellForm({ doc, mode: asked, close }: { doc: TellMe; mode: Mode; close: () => void }) {
  const [mode, setMode] = useState(asked);
  const [step, setStep] = useState<Step>(FIRST[asked]);
  const [c, setC] = useState<Choices>(doc.choices);
  const sample = isSample(doc), at = whereOf(doc);
  const [typed, setTyped] = useState<Typed>(asked === "setup" ? NOTHING_TYPED : { ...NOTHING_TYPED, to: at.to, from: at.from, server: at.server, port: at.port, user: at.user ?? at.to });
  const [allow, setAllow] = useState({ home: false, plain: false });
  const [answer, setAnswer] = useState<TestAnswer | null>(null);
  const [testing, setTesting] = useState(false);
  const toast = useToast(), once = useOnce();
  const [again, setAgain] = useState(false);
  const [wrong, setWrong] = useState("");
  const { change, busy } = useTellChange();
  const top = useRef<HTMLDivElement>(null), drawn = useRef(step);
  // Another step: a keyboard and a screen reader start at its top, not where the button before was.
  useEffect(() => { if (drawn.current !== step) { drawn.current = step; top.current?.focus({ preventScroll: true }); top.current?.closest(".overflow-y-auto")?.scrollTo?.(0, 0); } }, [step]);

  const go = (s: Step) => { setWrong(""); setStep(s); };
  const set = (x: Partial<Choices>) => { setWrong(""); setC({ ...c, ...x }); };
  // Another server is asked about anew: a yes to the home network or to no encryption was for the one before.
  const type = (x: Partial<Typed>) => { setWrong(""); setTyped({ ...typed, ...x }); if ("server" in x || "port" in x) setAllow({ home: false, plain: false }); };
  const steps = STEPS[mode], email = c.place === "email", { to, from } = addresses(doc, typed);
  const kinds: Kind[] = [...new Map([...doc.picked, ...doc.suggested].map((k) => [k.id, k])).values()].filter((k) => c.kinds.includes(k.id));
  const seen = kinds.length ? kinds : doc.suggested.slice(0, 1);
  const next = () => {
    const no = step === "place" ? placeProblem(c.place, typed) : step === "when" ? (c.kinds.length ? quietProblem(c) : "Pick at least one kind.") : "";
    if (no) { setWrong(no); return; }
    if (step === "place") setAgain(true);
    go(steps![steps!.indexOf(step) + 1]);
  };
  const test = (more: Partial<typeof allow> = {}) => {
    if (sample) { go(doc.shows === "wrong" && doc.on && !again ? "refused" : "took"); return; }
    const yes = { ...allow, ...more };
    setAllow(yes);
    once(async () => {
      setTesting(true);
      try {
        const said = await sendTest(mode === "test" ? null
          : { place: c.place, typed: email ? { to: typed.to, from: typed.from, server: typed.server, port: typed.port, user: typed.user, pass: typed.pass } : { [c.place]: typed[c.place as "slack" | "teams"] }, ...yes });
        setAnswer(said);
        go(said.took ? "took" : "refused");
      } catch (e) { toast(e instanceof Error ? e.message : "The test could not be sent.", "crit"); } finally { setTesting(false); }
    });
  };
  const save = () => {
    const no = quietProblem(c);
    if (no) setWrong(no); else change({ choices: c }, close);
  };
  const used = answer?.use ? { use: answer.use } : {};
  const done = () => {
    if (mode === "test") close();
    else if (mode === "where") change({ choices: { place: c.place }, ...used }, close);
    else change({ choices: c, on: true, ...used }, close);
  };
  const fix = () => { if (mode === "test") setMode("where"); go("place"); };

  const field = (key: keyof Typed, label: string, placeholder: string, hidden?: boolean) => (
    <label className="block text-caption font-medium">{label}
      <input className={cn(BOXED, "mt-1 text-[14px] font-normal")} type={hidden ? "password" : "text"} autoComplete="off" spellCheck={false} maxLength={300} placeholder={placeholder}
        value={typed[key]} onChange={(e) => type({ [key]: e.target.value })} />
    </label>
  );
  const cancel = <Button onClick={close}>Cancel</Button>;
  const primary = (words: string, press: () => void) => <Button variant="primary" disabled={busy || testing} onClick={press}>{words}</Button>;
  const back = steps && steps.indexOf(step) > 0 ? <Button onClick={() => go(steps[steps.indexOf(step) - 1])}>Back</Button> : undefined;
  const count = steps?.includes(step) ? `, step ${steps.indexOf(step) + 1} of ${steps.length}` : "";

  const how = <How place={c.place} server={typed.server || at.server} port={typed.port} sample={sample} plain={allow.plain || (mode !== "setup" && !!at.plain)} />;

  let body: ReactNode, footer: ReactNode, left: ReactNode = back;
  if (step === "place") {
    body = <>
      <Head>Where should a message go?</Head>
      {(Object.keys(PLACES) as Place[]).map((p) => <Opt key={p} type="radio" name="place" on={c.place === p} title={PLACES[p].name} line={PLACES[p].line} pick={() => set({ place: p })} />)}
      <div className="rounded-tile border border-line p-3">
        {email ? <>
          <div className="grid gap-x-4 gap-y-2.5 sm:grid-cols-2">
            {field("to", "Send to", "me@example.com")}{field("from", "Send from", "tidewater@example.com")}
            {field("server", "Mail server", "mail.example.com")}
            <Pull label="Port" value={typed.port} all={[["587", "587, the usual one"], ["465", "465"]]} pick={(port) => type({ port })} />
            {field("user", "Name you sign in with", "me@example.com")}{field("pass", "Password", "", true)}
          </div>
          <p className="mt-2 text-caption text-muted">If your mail service offers app passwords, use one here: a password made only for this. Its help pages explain how.</p>
        </> : <>
          {field(c.place as "slack" | "teams", "The channel’s address", "https://", true)}
          <p className="mt-2 text-caption text-muted">{c.place === "slack" ? "In Slack, make an “incoming webhook” for one channel and paste its address here."
            : "In Teams, on the channel, open Workflows, pick the one that posts when a web request comes in, and paste its address here."}</p>
          <p className="mt-2 text-caption text-muted">Everyone in that channel can read the messages. Anyone who has the address can post there, so keep it like a password.</p>
        </>}
      </div>
    </>;
    footer = <>{cancel}{primary("Continue", next)}</>;
  } else if (step === "when") {
    const has = (id: string) => c.kinds.includes(id);
    body = <>
      {mode === "setup" && <>
        <Head>What is worth a message?</Head>
        {doc.suggested.map((k) => <Opt key={k.id} type="checkbox" name={k.id} on={has(k.id)} title={k.title} line={`From ${k.tool}`}
          pick={(on) => set({ kinds: on ? [...c.kinds, k.id] : c.kinds.filter((x) => x !== k.id) })} />)}
        <p className="text-caption text-muted">{doc.kinds - doc.suggested.length} other kinds can be picked later, in the list.</p>
      </>}
      <Head>How often?</Head>
      <Opt type="radio" name="often" on={c.often === "hour"} title="At most one an hour" line="Everything new in one message." suggested pick={() => set({ often: "hour" })} />
      <Opt type="radio" name="often" on={c.often === "each"} title="One for each thing" line="As it comes up. After 10 in an hour the rest come together." pick={() => set({ often: "each" })} />
      <Opt type="radio" name="often" on={c.often === "day"} title="Once a day" line="One message with everything new. None when there is nothing." pick={() => set({ often: "day" })} />
      {c.often === "day" && <div className="rounded-tile border border-line p-3"><Pull label="At" value={c.at} all={HOURS} pick={(at) => set({ at })} />
        {dayHour(c) !== c.at && <p className="mt-2 text-caption text-muted">That is in your quiet hours, so it comes at {hour(dayHour(c))}.</p>}</div>}
      <Head>When not?</Head>
      <Opt type="checkbox" name="quiet" on={c.quiet} title="Quiet hours" line="What comes up then waits, and comes in one message after." pick={(quiet) => set({ quiet })} />
      {c.quiet && (
        <div className="flex flex-col gap-2.5 rounded-tile border border-line p-3">
          <div className="grid gap-x-4 gap-y-2.5 sm:grid-cols-2">
            <Pull label="From" value={c.quiet_from} all={HOURS} pick={(quiet_from) => set({ quiet_from })} />
            <Pull label="Until" value={c.quiet_until} all={HOURS} pick={(quiet_until) => set({ quiet_until })} />
            <Pull label="Time zone" value={c.zone} all={doc.zones.map((z): [string, string] => [z, z])} pick={(zone) => set({ zone })} />
          </div>
          <Opt type="checkbox" name="through" on={c.through} title="Let a risky change through" line="Only that kind, also at night." pick={(through) => set({ through })} />
        </div>
      )}
    </>;
    footer = <>{cancel}{mode === "setup" ? primary("Continue", next) : primary("Save", save)}</>;
  } else if (step === "say") {
    body = <>
      <Head>This is what a message looks like</Head>
      <Shown message={example(seen, c)} place={c.place} to={to} from={from} />
      <Head>Say more?</Head>
      <Opt type="checkbox" name="things" on={c.things} title="Names of servers, buckets and projects" line="Such as photo-archive" pick={(things) => set(sample || things ? { things } : { things, people: false, money: false })} />
      {sample ? <>
        <Opt type="checkbox" name="people" on={c.people} title="Names of people" line="Who made a change, such as Sam" pick={(people) => set({ people })} />
        <Opt type="checkbox" name="money" on={c.money} title="Amounts" line="Such as $212 of $200" pick={(money) => set({ money })} />
      </> : <Opt type="checkbox" name="people" on={c.people && c.money} title="Names of people, and amounts" line="The tool’s full sentence, with details such as $212 of $200" pick={(on) => set(on ? { things: true, people: true, money: true } : { people: false, money: false })} />}
      {(c.things || c.people || c.money) && <p role="status" className="rounded-tile border border-warn/40 bg-warn-soft px-3.5 py-2.5">These words leave this computer and stay in {email ? "your mailbox" : "the channel"}.</p>}
      {how}
    </>;
    footer = <>{cancel}{mode === "setup" ? primary("Continue", next) : primary("Yes, send it like this", save)}</>;
  } else if (step === "test") {
    body = <>
      <p>One test goes out now, to see that it arrives. <Leaves /></p>
      <Shown message={TEST} place={c.place} to={to} from={from} />
      {how}
    </>;
    footer = <>{cancel}{primary("Yes, send this test", () => test())}</>;
  } else if (step === "took") {
    body = <>
      <Box tone="ok" title={`The ${email ? "mail server" : "channel"} took the test`}>{email ? `Look at ${to}. It can take a minute, and may be in the spam folder.` : "Look at the channel."}</Box>
      {mode === "setup" && <>
        <Points title="When you turn it on" lines={[`${oftenText(c)}, about ${c.kinds.length} ${c.kinds.length === 1 ? "kind of thing" : "kinds of things"}.`, `Quiet hours: ${quietText(c)}.`, `${saysText(c)}.`, "What needs you already is not sent. Only what is new from now.", ...[readsText(doc.reads)].filter(Boolean)]} />
        <Points title="To undo" lines={["Settings, Tell me, Turn off for now. A message that was sent cannot be taken back."]} />
      </>}
    </>;
    left = <Button onClick={() => go("lost")}>It did not arrive</Button>;
    footer = primary(mode === "setup" ? "It arrived, turn it on" : mode === "where" ? "It arrived, use this" : "It arrived", done);
  } else if (step === "refused") {
    const ask = answer?.why_key;
    body = ask === "home" || ask === "plain" ? <>
      <Box tone="warn" title="The test was not sent">{answer?.why}</Box>
      <p>{ask === "home" ? "Use it only if you know this server. Messages stay on your own network until the server passes them on."
        : "Without encryption, anyone between this computer and the mail server can read the password and the messages. We recommend this only for a server on your own network."}</p>
    </> : <>
      <Box tone="crit" title="The test was not sent">{answer?.why && ask !== "password" ? answer.why : email ? "The mail server did not accept the name or the password." : `${PLACES[c.place].name} did not accept this address. It may have been removed there.`}</Box>
      <p className="text-caption text-muted">Nothing left this computer except the try to sign in. Tidewater does not try again by itself.</p>
      {(sample || answer?.code) && <FoldedText short title="Technical details" summary="text-[12px] leading-[1.4] text-muted"><p className="mt-2 font-mono text-caption text-muted">{answer?.code || (email ? "535 Authentication failed" : "404 Not found")}</p></FoldedText>}
    </>;
    footer = ask === "home" || ask === "plain" ? <>{cancel}<Button onClick={fix}>Change where</Button>{mode !== "test" && primary(ask === "home" ? "Use this server" : "Send without encryption", () => test({ [ask]: true }))}</>
      : <>{cancel}{primary(email ? "Check what I typed" : "Paste the address again", fix)}</>;
  } else {
    body = <>
      <Points title="Try this" lines={email ? ["Look in the spam folder.", `Check the address: ${to}.`, `Ask whoever runs the mail server whether “${from}” may send.`]
        : ["Check that you look at the channel the address was made for.", "Make a new address there and paste it."]} />
      <p className="text-caption text-muted">Tell me {doc.on ? "stays as it was." : "stays off."}</p>
    </>;
    footer = <><Button onClick={close}>Close</Button><Button onClick={fix}>Change where</Button>{primary("Send the test again", () => go("test"))}</>;
  }
  return (
    <Card2 title={`${TITLES[mode]}${count}`} close={close} footer={footer} left={left}>
      <div ref={top} tabIndex={-1} className="flex flex-col gap-3 outline-none">
        {sample && ["place", "test", "took", "refused"].includes(step) && <p className="rounded-tile bg-info-soft px-3.5 py-2 text-caption text-info" data-testid="sample-note">{SAMPLE_NOTE}</p>}
        {wrong && <p role="alert" className="rounded-tile bg-crit-soft px-3.5 py-2.5 text-crit">{wrong}</p>}
        {body}
        {!sample && step === "place" && <p className="text-caption text-muted">The {email ? "password" : "address"} stays on this computer and is not shown again. Nothing is sent yet.</p>}
      </div>
    </Card2>
  );
}

/** The question before the messages stop. */
export function TurnOff({ close }: { close: () => void }) {
  const { change, busy } = useTellChange();
  return (
    <Card2 title="Turn off Tell me for now?" close={close} footer={<><Button onClick={close}>Cancel</Button><Button variant="primary" disabled={busy} onClick={() => change({ on: false }, close)}>Turn off for now</Button></>}>
      <Points title="Stops" lines={["No message leaves this computer."]} />
      <Points title="Stays" lines={["Needs you on Home, as always.", "Where to send, and your choices."]} />
    </Card2>
  );
}

/** Asks before messages start again, and says where they go. */
export function TurnOn({ doc, close }: { doc: TellMe; close: () => void }) {
  const { change, busy } = useTellChange(), c = doc.choices;
  return (
    <Card2 title="Turn Tell me on?" close={close} footer={<><Button onClick={close}>Cancel</Button><Button variant="primary" disabled={busy} onClick={() => change({ on: true }, close)}>Yes, turn it on</Button></>}>
      <Shown message={example(doc.picked.length ? doc.picked : doc.suggested.slice(0, 1), c)} place={c.place} {...addresses(doc)} />
      <Points title="What will happen" lines={[<>From now on, what is new and picked is sent. <Leaves /></>, `${oftenText(c)}. Quiet hours: ${quietText(c)}.`]} />
      <Points title="What will not" lines={["What needs you already is not sent."]} />
    </Card2>
  );
}

/** After Tell me went off by itself: where to send is still on the computer, so leaving it off deletes that too. */
export function LeaveOff({ close }: { close: () => void }) {
  const { change, busy } = useTellChange();
  return (
    <Card2 title="Leave Tell me off?" close={close} footer={<><Button onClick={close}>Cancel</Button><Button variant="danger" disabled={busy} onClick={() => change({ forget: true }, close)}>Leave it off</Button></>}>
      <Points title="What will happen" lines={["No message leaves this computer, and this notice goes away.", "The password or channel address saved for Tell me is deleted from this computer."]} />
      <Points title="What stays" lines={["Needs you on Home, as always.", "The list of messages sent, on this computer."]} />
      <Points title="To undo" lines={["Set it up again."]} />
    </Card2>
  );
}

/** Asks before the address, and an email password with it, is removed from this computer. */
export function Forget({ doc, close }: { doc: TellMe; close: () => void }) {
  const { change, busy } = useTellChange(), email = doc.choices.place === "email";
  return (
    <Card2 title="Forget where to send?" close={close} footer={<><Button onClick={close}>Cancel</Button><Button variant="danger" disabled={busy} onClick={() => change({ forget: true }, close)}>Forget it</Button></>}>
      <Points title="What will happen" lines={["Tell me goes off.", `The ${email ? "mail server, the addresses and the password are" : "channel’s address is"} deleted from this computer.`]} />
      <Points title="What stays" lines={["The list of messages sent, on this computer.", "Messages that were sent, where they arrived."]} />
      <Points title="To undo" lines={[`Set it up again. You need the ${email ? "password" : "address"} for that.`]} />
    </Card2>
  );
}
