import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Loading, PageHead } from "@/components/blocks/page-head";
import { ReadProblem, useFailure } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { StatusPill } from "@/components/ui/status-pill";
import { useMe } from "@/lib/queries";
import { useListed, useTellChange, useTellMe } from "./data";
import { Forget, LeaveOff, TellForm, TurnOff, TurnOn, type Mode } from "./Forms";
import { addresses, Box, Card2, Leaves, ListFrame, Points, ROW, RowHead, Shown } from "./parts";
import {
  example, isSample, lineOf, oftenText, PLACES, quietText, readsText, saysText, sentLine, sentMessage, whereOf, type KindList, type KindRow, type Listed, type SentRow, type TellMe,
} from "./words";

const AT = "/settings/tell-me";
const SUB = "A short message outside the console when something needs you.";

/** Each page waits for the same answer. */
function Frame({ title, sub, children }: { title: string; sub: string; children: (doc: TellMe) => ReactNode }) {
  const me = useMe();
  const q = useTellMe(me.data);
  const failure = useFailure("tell-me", q);
  if (!me.data) return <Loading what="Tell me" />;
  if (!q.data) return failure ? <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} /> : <Loading what="Tell me" />;
  const doc = q.data;
  const pill = doc.not_sent || doc.went_off ? <StatusPill tone="crit">Messages do not go out</StatusPill> : doc.on ? <StatusPill tone="ok">On</StatusPill> : <StatusPill tone="muted">Off</StatusPill>;
  return (
    <div className="flex flex-col gap-4">
      {title !== "Tell me" && <Link to={AT} className="touch-44 self-start text-[13px] font-medium text-accent underline underline-offset-2">Back to Tell me</Link>}
      <PageHead title={title} pills={false} extra={title === "Tell me" ? pill : undefined} sub={sub} />
      {isSample(doc) && <p role="note" className="rounded-card bg-info-soft px-4 py-2.5 text-[13px] text-info">Made-up data, to try the pages. Nothing is sent from here.</p>}
      {children(doc)}
    </div>
  );
}

/** A card for a page that has nothing to show yet, and what to do about it. */
function Nothing({ title, line, children }: { title: string; line: string; children: ReactNode }) {
  return <Card className="flex flex-col items-center gap-3 px-4 py-9 text-center"><h2 className="page-title text-[20px]">{title}</h2><p className="max-w-[460px] text-muted">{line}</p>{children}</Card>;
}

/** The button that opens the setup. */
function SetUp({ doc }: { doc: TellMe }) {
  const [open, setOpen] = useState(false);
  return <><Button variant="primary" onClick={() => setOpen(true)}>{doc.went_off ? "Set it up again" : "Set it up"}</Button>{open && <TellForm doc={doc} mode="setup" close={() => setOpen(false)} />}</>;
}

/** Its file is damaged: off, and nobody turned it off. */
function WentOff({ doc }: { doc: TellMe }) {
  const [leave, setLeave] = useState(false);
  return (
    <>
      <Box tone="warn" title="Tell me turned itself off" buttons={<><SetUp doc={doc} /><Button onClick={() => setLeave(true)}>Leave it off</Button></>}>
        The Tell me settings file on this computer is damaged, so your choices are lost. No messages are sent until you set it up again. Everything that needs you is on Home.
      </Box>
      {leave && <LeaveOff close={() => setLeave(false)} />}
    </>
  );
}

/** One setting: its name, how it stands, and its button. The search finds it by data-setting. */
const Row = ({ title, line, children }: { title: string; line: string; children?: ReactNode }) => (
  <div data-setting={title.toLowerCase().replaceAll(" ", "-")} className="flex items-center gap-3 border-t border-line py-3 first-of-type:border-t-0">
    <div className="min-w-0 flex-1"><b className="font-semibold">{title}</b><p className="text-[13px] text-muted [overflow-wrap:anywhere]">{line}</p></div>{children}
  </div>
);

const SHOWS: [TellMe["shows"], string][] = [["normal", "As usual"], ["empty", "Nothing set up yet"], ["wrong", "Something is wrong"]];
/** The sample's own card: what it shows, on these pages and on Home. */
function SampleCard({ doc }: { doc: TellMe }) {
  const { show, busy } = useTellChange();
  return (
    <Card>
      <CardTitle>What the sample shows</CardTitle>
      <p className="my-2 text-[13px] text-muted">For these pages and Home. Picking one puts the choices back to how they were at first.</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="What the sample shows">
        {SHOWS.map(([key, name]) => <Button key={key} aria-pressed={doc.shows === key} disabled={busy} className={doc.shows === key ? "border-accent bg-accent-soft text-accent" : undefined} onClick={() => show(key)}>{name}</Button>)}
      </div>
    </Card>
  );
}

/** Settings, Tell me: short messages outside the console when something needs somebody. */
export function TellMePage() {
  return <Frame title="Tell me" sub={SUB}>{(doc) => <Tell doc={doc} />}</Frame>;
}

/** That page once it is read: how messages stand, and each part with its Change. */
function Tell({ doc }: { doc: TellMe }) {
  const [open, setOpen] = useState<Mode | "on" | "off" | "forget" | null>(null);
  const c = doc.choices, email = c.place === "email", wrong = doc.not_sent > 0, sample = isSample(doc), at = whereOf(doc), one = doc.not_sent === 1;
  const again = !doc.why_key || doc.why_key === "password" || doc.why_key === "address";
  const close = () => setOpen(null);
  const button = (words: string, what: NonNullable<typeof open>, name?: string) => <Button onClick={() => setOpen(what)} aria-label={name}>{words}</Button>;
  if (doc.went_off) return <WentOff doc={doc} />;
  if (!doc.set) return <><Nothing title="Off: nothing leaves this computer" line="Pick where a message goes and what is worth one. You see the exact words before anything is sent."><SetUp doc={doc} /></Nothing>{sample && <SampleCard doc={doc} />}</>;
  const names = doc.picked.slice(0, 3).map((k) => k.title.toLowerCase()).join(", "), more = c.kinds.length - 3, reads = readsText(doc.reads);
  return (
    <>
      {wrong && (
        <Box tone={sample ? "crit" : "warn"} title={one ? "The last message could not be sent" : `The last ${doc.not_sent} messages could not be sent`} buttons={<>
          <Button variant="primary" onClick={() => setOpen("where")}>{!again ? "Change where" : email ? "Type the password again" : "Paste the address again"}</Button>
          <Button asChild><Link to={`${AT}/sent?show=bad`}>{one ? "See the message" : `See the ${doc.not_sent} messages`}</Link></Button></>}>
          {doc.why ?? (email ? "Your mail server did not accept the password." : `${PLACES[c.place].name} did not accept the address.`)}{" "}
          {doc.stopped === false ? "Tidewater tries again every hour." : again ? "Tidewater stopped trying, so that you are not locked out." : "Tidewater stopped trying."} Nothing is lost: everything that needs you is on Home.
        </Box>
      )}
      {!doc.on && <Box tone="plain" title="Off for now" buttons={<Button variant="primary" onClick={() => setOpen("on")}>Turn on</Button>}>No message is sent. Your choices are kept.{reads && ` ${reads}`}</Box>}
      <Card>
        <CardTitle>Your choices</CardTitle>
        <Row title="Where" line={email ? `Email to ${at.to}, through ${at.server}` : `${PLACES[c.place].name}, one channel`}>{button("Change", "where", "Change where")}</Row>
        <Row title="What" line={c.kinds.length ? `${c.kinds.length} of ${doc.kinds} kinds: ${names}${more > 0 ? ` and ${more} more` : ""}` : "Nothing picked, so no message is sent"}>
          <Button asChild><Link to={`${AT}/kinds`} aria-label="Change what">Change</Link></Button></Row>
        <Row title="How often" line={`${oftenText(c)}. The same thing is not told twice.`}>{button("Change", "when", "Change how often")}</Row>
        <Row title="Quiet hours" line={quietText(c)}>{button("Change", "when", "Change quiet hours")}</Row>
        <Row title="What it says" line={saysText(c)}>{button("See the words", "say")}</Row>
      </Card>
      <Card>
        <CardTitle className="flex flex-wrap items-center gap-2.5">Messages <Leaves /></CardTitle>
        <Row title={!doc.last ? "No message yet" : wrong ? `Last one that arrived: ${doc.last} UTC` : `Last message: ${doc.last} UTC`}
          line={!doc.last ? "The first one shows in the list." : wrong ? one ? "1 later message was not sent" : `${doc.not_sent} after it were not sent` : `It arrived at your ${email ? "mail server" : "channel"}`}>
          <Button asChild><Link to={`${AT}/sent`}>Messages sent</Link></Button></Row>
        <Row title="Send a test" line="You see its words first.">{button("Send a test", "test")}</Row>
      </Card>
      <p className="text-[13px] text-muted">Messages go out only while this computer is on. After a break you get one message with what still needs you.</p>
      {doc.on && reads && <p className="text-[13px] text-muted" data-testid="reads">{reads}</p>}
      <div className="flex flex-wrap gap-2">{doc.on && button("Turn off for now", "off")}<Button variant="danger" onClick={() => setOpen("forget")}>Forget where to send</Button></div>
      {doc.changed && <p className="text-[13px] text-muted">Last changed by {doc.changed.by}, {doc.changed.when} UTC.</p>}
      {sample && <SampleCard doc={doc} />}
      {open === "on" ? <TurnOn doc={doc} close={close} /> : open === "off" ? <TurnOff close={close} /> : open === "forget" ? <Forget doc={doc} close={close} />
        : open && <TellForm doc={doc} mode={open} close={close} />}
    </>
  );
}

/** Which kinds of things are worth a message. */
export function KindsPage() {
  return (
    <Frame title="What is worth a message" sub="All of these show under Needs you on Home, picked or not. Pick only the ones that cannot wait until you open the console.">
      {(doc) => (doc.set ? <Kinds doc={doc} /> : <Nothing title="Nothing is picked yet" line="Tell me is off. Set it up first: three kinds are suggested, and you can change them here later."><SetUp doc={doc} /></Nothing>)}
    </Frame>
  );
}

/** The list of kinds. "Tell me" asks once more and then keeps it; "Stop" is kept at once. */
function Kinds({ doc }: { doc: TellMe }) {
  const { query, ask, q } = useListed<KindList>("kinds", true);
  const failure = useFailure("kinds", query);
  const { pick, busy } = useTellChange();
  const [asked, setAsked] = useState<KindRow | null>(null);
  const [silent, setSilent] = useState(false);
  const list = query.data, c = doc.choices, close = () => setAsked(null);
  if (!list) return failure ? <ReadProblem error={failure} again={query.refetch} asking={query.isFetching} /> : <Loading what="the kinds" />;
  return (
    <>
      {list.silent_tool && (
        <Box tone="warn" title={`${list.silent_tool} does not answer`} buttons={<Button disabled={list.silent_on || busy} onClick={() => setSilent(true)}>Tell me when a tool stops answering</Button>}>
          {isSample(doc) ? "You get no message about your servers until it does." : "You get no messages about this tool until it answers."}</Box>
      )}
      <Card>
        <CardTitle className="mb-3">Kinds</CardTitle>
        <ListFrame list={list} q={q} ask={ask} label="Search by tool or by what happens" chips={[["all", "All"], ["on", "Message"], ["off", "No message"]]} reading={query.isPlaceholderData}>
          <RowHead names={["What happens", "What the message says", ""]} />
          {list.rows.map((k) => (
            <div key={k.id} className={ROW} data-testid="kind">
              <div><b className="font-semibold">{k.title}</b><span className="block text-[13px] text-muted">{k.tool}</span></div>
              <div className="font-mono text-[12.5px] [overflow-wrap:anywhere]">{lineOf(k, c)}</div>
              <div>{k.mute ? <StatusPill tone="warn">Does not answer</StatusPill> : k.on ? <StatusPill tone="ok">Message</StatusPill> : k.suggested ? <StatusPill tone="muted">Suggested</StatusPill> : null}</div>
              <div>{k.on ? <Button disabled={busy} aria-label={`Stop: ${k.title}`} onClick={() => pick(k.id, false)}>Stop</Button> : <Button aria-label={`Tell me: ${k.title}`} onClick={() => setAsked(k)}>Tell me</Button>}</div>
            </div>
          ))}
        </ListFrame>
      </Card>
      {asked && (
        <Card2 title="Tell you about this?" close={close} footer={<><Button onClick={close}>Cancel</Button><Button variant="primary" disabled={busy} onClick={() => pick(asked.id, true, close)}>Yes, tell me</Button></>}>
          <p>{asked.title}</p>
          <Shown message={example([asked], c)} place={c.place} {...addresses(doc)} />
          <Points title="When" lines={[`${oftenText(c)}. Quiet hours: ${quietText(c)}.`]} />
          <Points title="To undo" lines={["Press Stop on the same line."]} />
          {!doc.on && <p className="text-caption text-muted">Tell me is off for now, so nothing is sent until you turn it on.</p>}
        </Card2>
      )}
      {silent && (
        <Card2 title="Tell you when a tool stops answering?" close={() => setSilent(false)} footer={<><Button onClick={() => setSilent(false)}>Cancel</Button>
          <Button variant="primary" disabled={busy} onClick={() => pick("silent", true, () => setSilent(false))}>Yes, tell me</Button></>}>
          <Points title="When" lines={[`${oftenText(c)}. Quiet hours: ${quietText(c)}.`]} />
          <Points title="To undo" lines={["Press Stop on its line in the list."]} />
        </Card2>
      )}
    </>
  );
}

/** The messages that were sent, word for word. */
export function SentPage() {
  return (
    <Frame title="Messages sent" sub="What left this computer, word for word. The list stays on this computer, for a year.">
      {(doc) => (doc.shows === "empty"
        ? <Nothing title="No message has left this computer" line={doc.on ? "The first one shows here." : "Tell me is off."}>{doc.set ? <Button asChild><Link to={AT}>Back to Tell me</Link></Button> : <SetUp doc={doc} />}</Nothing>
        : <Sent doc={doc} />)}
    </Frame>
  );
}

/** That list; a message opens in a card. */
function Sent({ doc }: { doc: TellMe }) {
  const { query, ask, q } = useListed<Listed<SentRow>>("sent", true);
  const failure = useFailure("sent", query);
  const [open, setOpen] = useState<SentRow | null>(null);
  const list = query.data, bad = list?.counts.bad ?? 0, place = doc.choices.place, close = () => setOpen(null);
  if (!list) return failure ? <ReadProblem error={failure} again={query.refetch} asking={query.isFetching} /> : <Loading what="the messages" />;
  return (
    <>
      {bad > 0 && (
        <Box tone="crit" title={bad === 1 ? "1 message was not sent" : `${bad} messages were not sent`} buttons={<Button asChild variant="primary"><Link to={AT}>See what to do</Link></Button>}>
          {bad === 1 ? "It won’t be sent later." : "They are not sent later one by one."} When it works again you get one message with what still needs you.</Box>
      )}
      <Card>
        <CardTitle className="mb-3">Messages</CardTitle>
        <ListFrame list={list} q={q} ask={ask} label="Search by tool, words or day" chips={[["all", "All"], ["ok", "Sent"], ["bad", "Not sent"], ["test", "Tests"]]} reading={query.isPlaceholderData}>
          <RowHead names={["When (UTC)", "What it said", "Result"]} />
          {list.rows.map((m) => (
            <div key={m.id} className={ROW} data-testid="sent">
              <div><b className="font-semibold">{m.when}</b></div>
              <div className="font-mono text-[12.5px] [overflow-wrap:anywhere]">{sentLine(m)}</div>
              <div>{m.state === "trying" ? <StatusPill tone="warn">Trying again</StatusPill> : m.state === "maybe" ? <StatusPill tone="warn">Not sure</StatusPill> : m.failed ? <StatusPill tone="crit">Not sent</StatusPill> : <StatusPill tone="ok">Sent</StatusPill>}</div>
              <div><Button aria-label={`Open the message of ${m.when}`} onClick={() => setOpen(m)}>Open</Button></div>
            </div>
          ))}
        </ListFrame>
      </Card>
      {open && (
        <Card2 title={`${open.state === "trying" ? "Trying again" : open.state === "maybe" ? "Not sure" : open.failed ? "Not sent" : "Sent"}, ${open.when} UTC`} close={close} footer={<>
          {open.failed && <Button asChild><Link to={AT}>See what to do</Link></Button>}<Button variant="primary" onClick={close}>Close</Button></>}>
          {open.failed && <Box tone="crit" title="This did not leave the computer">{open.why ?? (place === "email" ? "The mail server did not accept the password." : "The address was not accepted.")}</Box>}
          {!open.failed && open.why && <Box tone="warn" title={open.state === "trying" ? "This has not left the computer yet" : "This may not have arrived"}>{open.why}</Box>}
          <p className="text-caption text-muted">{open.failed || open.state === "trying" ? "It would have said:" : "Word for word:"}</p>
          <Shown message={sentMessage(open)} place={place} {...addresses(doc)} />
        </Card2>
      )}
    </>
  );
}
