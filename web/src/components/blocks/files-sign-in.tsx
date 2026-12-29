import { HardDrive } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AllowInAws, CopyMessage, TEXT_LINK, TITLE } from "@/components/blocks/aws-allow";
import { Problem } from "@/components/blocks/page-head";
import { Button } from "@/components/ui/button";
import { ButtonRow } from "@/components/ui/button-row";
import { SubHead } from "@/components/ui/heading";
import { StatusPill } from "@/components/ui/status-pill";
import { useSigningIn, type AwsSignInState } from "@/lib/aws-sign-in";
import { nowhere } from "@/lib/focus";
import { usePressing } from "@/lib/once";
import type { PageDoc } from "@/lib/plugins";
import { isTeam, useMe } from "@/lib/queries";
import { sizeWords, stopAllUploads, useUploads } from "@/lib/uploads";
import { cn } from "@/lib/utils";
import { useToast } from "@/shell/toast";

// A person's own sign-in to AWS on a files page, screen by screen.

/** AWS's own three roles in plain words. Any other name says nothing about what the role allows. */
const PLAIN: Record<string, [string, string]> = {
  ReadOnlyAccess: ["Look, but not change", "Usually lets you open and download files."],
  PowerUserAccess: ["Do almost everything", "Usually lets you upload and download files. Can't manage who has access."],
  AdministratorAccess: ["Do everything", "Full control of the AWS account. Most people don't need this to work with files."],
};
const COMPANY = "Your company made this role, so Tidewater can't say what it allows.";
const ASK_ADMIN = "Could you add our AWS sign-in address in Tidewater? It's under Settings, AWS connection. Then I can open files there.";

/** A name as AWS writes it, such as a role. */
export const Mono = ({ children }: { children: string }) => <span className="font-mono text-[12.5px] text-fg [overflow-wrap:anywhere]">{children}</span>;
/** The words under a screen's title. */
const Lead = ({ children }: { children: ReactNode }) => <p className="mt-1 max-w-[62ch] text-muted">{children}</p>;
/** An amber box: what went wrong, read out when it comes. */
const Note = ({ children }: { children: ReactNode }) => <p role="status" className="mt-2.5 break-words rounded-tile border border-warn/30 bg-warn-soft px-3.5 py-3">{children}</p>;
/** The row of buttons at the end of a screen. */
const Acts = ({ children }: { children: ReactNode }) => <ButtonRow className="mt-4 gap-2.5">{children}</ButtonRow>;

type SigningIn = ReturnType<typeof useSigningIn>;

/** The frame of every screen. at: which one it is; the keyboard goes on from the top when the pressed button is gone. */
function Frame({ label, at, wrong, children }: { label: string; at: string; wrong: unknown; children: ReactNode }) {
  const top = useRef<HTMLDivElement>(null);
  const was = useRef(at);
  useEffect(() => {
    if (was.current !== at && nowhere()) top.current?.focus();
    was.current = at;
  }, [at]);
  return (
    <div ref={top} tabIndex={-1} role="group" aria-label={label} className="files-wide flex flex-col gap-3 outline-none" data-testid="files-sign-in">
      {!!wrong && <Problem error={wrong} />}
      <div className="rounded-tile border border-line p-[22px] max-sm:p-4">{children}</div>
    </div>
  );
}

/** Picks the role to sign in with, when AWS gives the person more than one. */
function Roles({ now, busy, use, cancel }: { now: AwsSignInState; busy: boolean; use: (role: string, keep: boolean) => void; cancel: () => void }) {
  const [role, setRole] = useState("");
  const [keep, setKeep] = useState(true);
  const name = useId();
  const roles = now.roles ?? [];
  return (
    <>
      <SubHead className={TITLE}>Sign in as</SubHead>
      {now.gone ? (
        <Note>
          AWS no longer gives you <b className="font-semibold [overflow-wrap:anywhere]">{now.gone}</b>, the role you used last time.{" "}
          {roles.length === 1 ? "You have one role left. Pick it to go on." : "Pick another one."} If you need it back, ask whoever manages AWS.
        </Note>
      ) : <Lead>You have more than one role in this AWS account. A role decides what you can do there. Pick the one to use for your files.</Lead>}
      <div role="radiogroup" aria-label="Sign in as" className="mt-3.5 divide-y divide-line overflow-hidden rounded-tile border border-line">
        {roles.map((r) => {
          const [title, line] = Object.hasOwn(PLAIN, r) ? PLAIN[r] : [r, COMPANY];
          return (
            <label key={r} className={cn("grid min-h-[60px] cursor-pointer grid-cols-[18px_minmax(0,1fr)] items-center gap-x-3.5 gap-y-1 px-4 py-3 sm:grid-cols-[18px_minmax(0,1fr)_auto]",
              role === r ? "bg-accent/10" : "hover:bg-panel-2")}>
              <input type="radio" name={name} value={r} checked={role === r} onChange={() => setRole(r)} className="size-[17px] accent-accent-solid" />
              <span className="min-w-0"><span className="block text-[14px] font-semibold [overflow-wrap:anywhere]">{title}</span><span className="text-muted">{line}</span></span>
              <span className="justify-self-start empty:hidden max-sm:col-start-2">
                {now.in_use === r ? <StatusPill tone="ok">You use this now</StatusPill> : title !== r && <span className="font-mono text-[12.5px] text-muted">{r}</span>}
              </span>
            </label>
          );
        })}
      </div>
      <label className="mt-4 flex cursor-pointer items-start gap-2.5">
        <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} className="mt-0.5 size-[17px] shrink-0 accent-accent-solid" />
        <span><span className="font-medium">Use this role next time too</span><br /><span className="text-muted">Tidewater keeps only the role's name. You can change it any time on this page.</span></span>
      </label>
      <Acts>
        <Button variant="primary" disabled={busy || !role} aria-busy={busy || undefined} onClick={() => use(role, keep)}>Continue</Button>
        <Button disabled={busy} onClick={cancel}>Cancel</Button>
      </Acts>
    </>
  );
}

/** Somebody else's sign-in, or nobody knows whose: not used, and what to do. */
function NotYours({ now, busy, again, cancel }: { now: AwsSignInState; busy: boolean; again: () => void; cancel: () => void }) {
  const me = useMe().data?.person?.name;
  return (
    <>
      {now.why === "someone-else" ? (
        <>
          <SubHead className={TITLE}>Someone else pressed Allow</SubHead>
          <Lead>You're signed in to Tidewater{me ? ` as ${me}` : ""}, but AWS says another person allowed this. So Tidewater didn't use their access, and no files were opened.</Lead>
          <div className="mt-3.5 rounded-tile border border-line bg-bg px-4 py-3.5">
            <p className="text-[14px] font-semibold">What to do</p>
            <ol className="mt-2.5 flex list-decimal flex-col gap-1.5 pl-5">
              <li>If your browser is still signed in to AWS as someone else, sign out there first.</li>
              <li>Press Try again, and sign in to AWS as yourself.</li>
              <li>Press the Allow button yourself. Don't send the code to anyone.</li>
            </ol>
          </div>
        </>
      ) : <><SubHead className={TITLE}>AWS didn't say whose sign-in this is</SubHead><Lead>Tidewater didn't use it. Try again in a minute.</Lead></>}
      <Acts>
        <Button variant="primary" disabled={busy} aria-busy={busy || undefined} onClick={again}>Try again</Button>
        <Button disabled={busy} onClick={cancel}>Cancel</Button>
      </Acts>
    </>
  );
}

const notYours = (now?: AwsSignInState) => now?.state === "refused" && (now.why === "someone-else" || now.why === "not-known");

/** The screens between the press and the files: the code, the roles, and a sign-in that is not the person's. Null on any other. */
function steps({ s, plugin, busy, press, again, cancel, toast }: { s: SigningIn; plugin: string; busy: boolean; press: (what: () => Promise<unknown>) => Promise<unknown>;
  again: () => void; cancel: () => void; toast: ReturnType<typeof useToast> }) {
  const now = s.now;
  if (now?.state === "code" && now.code) return (
    <AllowInAws code={now.code} link={now.link} busy={busy} cancel={cancel} files={plugin}>The sign-in is kept in memory only and is forgotten when you sign out.</AllowInAws>
  );
  if (now?.state === "role") return <Roles now={now} busy={busy} cancel={cancel} use={(role, keep) => void press(async () => {
    if ((await s.pick(role, keep)).state === "in") toast(`Signed in as ${role}. ${keep ? "Tidewater uses it next time too." : "Tidewater asks again next time."}`, "ok");
  })} />;
  if (now && notYours(now)) return <NotYours now={now} busy={busy} again={again} cancel={cancel} />;
  return null;
}

/** Nobody has said where the team signs in to AWS: who can, and for an admin the way there. */
function NoAddress({ doc, commands }: { doc: PageDoc; commands: ReactNode }) {
  const me = useMe().data;
  return (
    <Frame label={doc.title} at="no-address" wrong={null}>
      {isTeam(me) && me?.aws_address ? (
        <>
          <SubHead className={TITLE}>One thing to set up first</SubHead>
          <Lead>Tidewater needs to know where your team signs in to AWS. You add it once, in Settings. Then everyone can open files here.</Lead>
          <Acts><Button variant="primary" asChild><a href="/app/settings/aws">Add the address in Settings</a></Button></Acts>
        </>
      ) : (
        <>
          <SubHead className={TITLE}>Files aren't set up here yet</SubHead>
          <Lead>An admin needs to add your AWS sign-in address first. Ask an admin of this Tidewater to open Settings, then AWS connection.</Lead>
          <Acts><CopyMessage label="Copy a message to send" text={ASK_ADMIN} /></Acts>
        </>
      )}
      {commands && <div className="mt-3.5">{commands}</div>}
    </Frame>
  );
}

interface Asked { doc: PageDoc; plugin: string; openDrive?: () => void; commands: ReactNode }

/** The sign-in in the place of the files, or what to set up first when nobody has said where the team signs in. */
export function FilesSignIn(p: Asked) {
  return p.doc.sign_in?.no_address ? <NoAddress doc={p.doc} commands={p.commands} /> : <SignInFirst {...p} />;
}

/** Uploads that wait for this sign-in: what is sent already is kept. */
function Held({ plugin }: { plugin: string }) {
  const held = useUploads().filter((u) => u.plugin === plugin && u.state === "held");
  if (!held.length) return null;
  const all = (k: "sent" | "size") => sizeWords(held.reduce((n, u) => n + u[k], 0));
  return <> Sign in again and your {held.length === 1 ? "upload carries" : "uploads carry"} on. {all("sent")} of {all("size")} is sent.</>;
}

/** The first screen, then the ones between it and the files. */
function SignInFirst({ doc, plugin, openDrive, commands }: Asked) {
  const s = useSigningIn(plugin), now = s.now;
  const { busy, problem: failed, press } = usePressing();
  const toast = useToast();
  const cancel = () => void press(now?.changing ? s.keepRole : s.cancel);
  const step = steps({ s, plugin, busy, press, cancel, toast, again: () => void press(() => s.start(now?.changing ? { change: true } : {})) });
  const why = now?.message || doc.sign_in?.problem;
  return (
    <Frame label={doc.title} at={step ? `${now?.state}${now?.code ?? ""}` : "first"} wrong={failed || s.error}>
      {step ?? (
        <>
          <SubHead className={TITLE}>{doc.sign_in?.title || "Sign in to AWS to see your files"}</SubHead>
          {why && <Note>{why}<Held plugin={plugin} /></Note>}
          {doc.sign_in?.line && <Lead>{doc.sign_in.line}</Lead>}
          {now?.role && (
            <p className="mt-3.5">You'll sign in as <Mono>{now.role}</Mono>, like last time.{" "}
              <button type="button" className={TEXT_LINK} disabled={busy} onClick={() => void press(() => s.start({ another: true }))}>Use another role</button></p>
          )}
          <Acts>
            <Button variant="primary" disabled={busy} aria-busy={busy || undefined} onClick={() => void press(() => s.start())}>
              {why ? "Sign in again" : doc.sign_in?.label || "Sign in to AWS"}
            </Button>
            {openDrive && doc.drive && <Button onClick={openDrive}><HardDrive aria-hidden />{doc.drive.label}</Button>}
          </Acts>
          {commands && <div className="mt-3.5">{commands}</div>}
        </>
      )}
    </Frame>
  );
}

/** Change role: it asks first, then goes through AWS once more. The sign-in there is goes on until the new one is done. */
export function ChangeRole({ doc, plugin, role, done }: { doc: PageDoc; plugin: string; role: string; done: () => void }) {
  const s = useSigningIn(plugin), now = s.now;
  const { busy, problem: failed, press } = usePressing();
  const toast = useToast();
  const [begun, setBegun] = useState(false);
  const go = () => void press(async () => {
    await stopAllUploads(plugin);   // first, while the sign-in they run on can still clear their pieces
    await s.start({ change: true });
    setBegun(true);
  });
  const over = begun && !!now && !now.changing && now.state !== "code" && now.state !== "role" && now.state !== "refused";
  useEffect(() => { if (over) done(); }, [over, done]);
  const keep = () => void press(async () => { if (begun) await s.keepRole(); done(); });
  const step = begun ? steps({ s, plugin, busy, press, cancel: keep, again: go, toast }) : null;
  return (
    <Frame label={doc.title} at={step ? `${now?.state}${now?.code ?? ""}` : "ask"} wrong={failed || (begun && s.error)}>
      {step ?? (
        <>
          <SubHead className={TITLE}>Change role?</SubHead>
          {begun && now?.state === "refused" && now.message && <Note>{now.message}</Note>}
          <Lead>You're signed in as <Mono>{role}</Mono>. To change it, AWS asks you to press the Allow button once more. Then you pick from your roles. Uploads that are still running will stop.</Lead>
          <Acts>
            <Button variant="primary" disabled={busy} aria-busy={busy || undefined} onClick={go}>Go to AWS</Button>
            <Button disabled={busy} onClick={keep}>Keep this role</Button>
          </Acts>
        </>
      )}
    </Frame>
  );
}
