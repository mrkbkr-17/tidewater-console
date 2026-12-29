import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { ApiError, getJson, postJson } from "@/lib/api";
import { isTeam, useMe } from "@/lib/queries";
import { save } from "@/lib/save";
import { keep, stored } from "@/lib/stored";
import { asksSetup } from "@/pages/first-run/state";
export { inFours } from "@/components/ui/account-number";
import { dropCopy, keepSetup, keptNow, useKept } from "@/pages/setup/kept";

// Where AWS sign-in stands. The server keeps what counts (the file, the test, the choice), and which page the person was on
// (setup/kept.ts), as what they did on AWS's own pages nobody else knows.

/** The ways a test sign-in can fail, as the server names them. */
export type Reason = "address" | "subject" | "groups" | "file" | "time" | "other" | "not_in_group";
/** A group in AWS as the person typed it: its id there, and its name. */
export interface TypedGroup { id: string; name: string }
/** How far AWS sign-in is, from the server. */
export interface IdentityCenter {
  base: string; address: string; file_saved: boolean; /** username: the sign-in name; "" when AWS sent none. */ tested: { name: string; email?: string; username?: string; groups: string[] } | null;
  /** The group for admins the person made in AWS, as they typed it: for showing and picking only. id "": they went on without it. */ own_group?: TypedGroup | null;
  /** The groups in use, once it is on. name "": not known. */ groups?: { id: string; aws_group: string; name: string }[];
  /** A sign-in through AWS is set up. Whether people can use it now is the choice's `on`. */ on: boolean;
  group: string; /** What that group is called, when it is known: for showing only. */ group_name?: string; has_admin: boolean;   // who may sign in, and whether anyone but the owner is an admin
  last_test: { at: number; worked: boolean } | null;
  /** Why the last test failed: one of the server's fixed reasons, its own sentence, and the two addresses AWS must have. again: "Test it again". */
  failed?: { reason: Reason; said: string; again: boolean; acs: string; audience: string } | null;
  admin_group?: string;   // only where the settings file names the provider
  from_settings: boolean; provider: string;
  /** The account AWS's file names, when that is not the one kept (twelve digits). Only a hint: the file is kept either way. */
  other_account?: string | null;
  /** The account AWS's file names, whether or not a number is kept. As much a hint. */
  sign_in_account?: string | null;
}
/** How people sign in: what was chosen, and whether AWS sign-in is on. */
export interface SignInChoice {
  choice: "aws" | "password" | "company" | null; aws_ready: boolean; on: boolean; from_settings: boolean; problem: string;
  /** While it is on: the name of who did the test sign-in, "" without one. */ person?: string;
  /** Where "set up your tools" leads. */ next: string;
  /** The first setup's AWS sign-in part is still to do or skip. */ first_setup?: boolean;
}
/** The server's part for AWS sign-in. */
export const IC = "/api/v1/identity-center";
/** Where the choice of how to sign in is kept. */
export const CHOICE = "/api/v1/signin-choice";
/** Where the number of the AWS account Tidewater manages is kept. */
export const ACCOUNT = "/api/v1/setup/aws-account";
/** Settings, People. */
export const PEOPLE_PAGE = "/settings/people";

/** Reads how far AWS sign-in is. */
export const useIdentityCenter = (enabled = true) => useQuery({ queryKey: ["identity-center"], queryFn: () => getJson<IdentityCenter>(IC), enabled });
/** Reads how people sign in. */
export const useSignInChoice = (enabled = true) => useQuery({ queryKey: ["signin-choice"], queryFn: () => getJson<SignInChoice>(CHOICE), enabled });

/** The AWS account Tidewater is to manage, as the person typed it, or null. Only shown beside the steps, so no page waits on a failure. */
export const useAwsAccount = (enabled = true) => useQuery({ queryKey: ["aws-account"], enabled, retry: false, queryFn: async ({ signal }) => {
  try { return await getJson<{ number: string | null }>(ACCOUNT, signal); } catch (e) { if (e instanceof ApiError && e.status === 404) return { number: null }; throw e; }
} });
const TWELVE = /^\d{12}$/;
/** Whether it is an AWS account number: twelve digits and nothing else. */
export const isAccount = (n: string | null | undefined): n is string => !!n && TWELVE.test(n);

/** The admin account only, from a page of the setup. That page may have been open since before AWS sign-in was turned on: the server then
 *  refuses, nothing changes, and the answer is how it stands now (`on`). */
export async function skipAws(): Promise<SignInChoice> {
  try {
    return await postJson<SignInChoice>(CHOICE, { choice: "password", from: "setup" });
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 409) throw e;
    const now = await getJson<SignInChoice>(CHOICE);
    if (!now.on || now.from_settings) throw e;
    return now;
  }
}

/** The pages of AWS sign-in are opened as part of the first setup: "Do this later" is there, and its last page follows. */
export const inSetup = (choice?: SignInChoice) => placeNow().part === "now" || choice?.first_setup === true;
/** The first setup's last page (setup/tools/ToolsPart.tsx, setup/order/SetupOrder.tsx), and where its last part begins or goes on. */
export const LAST = "/first-run#on", TO_SIGN_IN = "/first-run#sign-in";
/** After AWS sign-in was turned on: the setup's last page, or in Settings what the server says. To be asked before the place is forgotten. */
export const afterOn = (choice?: SignInChoice): { here: boolean; state: object } => ({ here: inSetup(choice), state: inSetup(choice) ? { moved: true } : { awsOn: true } });

/** An address the server names ("/app/first-run#start") as the router knows it. */
export const inApp = (address: string) => address.replace(/^\/app(?=\/|$)/, "") || "/";

export { usePressing as usePress } from "@/lib/once";

const FILE = "/signin/identity-center/metadata.xml";
/** The name that file is saved under. */
export const OWN_FILE = "tidewater-sign-in.xml";
/** The console's file for AWS. */
export const saveConsoleFile = () => save.file(FILE, OWN_FILE);

/** How the person signs in to AWS today: through IAM Identity Center, or with an email address and a password; then it is still to be turned on. */
export const FITS = ["have", "alone"] as const;
/** have: through IAM Identity Center. alone: with an email address and a password. */
export type Fits = (typeof FITS)[number];
/** The pages a person can come back to. The last one is not among them. */
export const PAGES = ["how", "main", "turn-on", "user", "add", "maps", "group", "assign", "test"] as const;
/** One of those pages. */
export type PageName = (typeof PAGES)[number];
/** Whether an address names one of them. */
export const isPage = (p: unknown): p is PageName => PAGES.some((x) => x === p);

/** Who the test signed in: their name with their email address; without a name from AWS, the address alone. The server then has the part
 *  before the @ as the name (signin/saml.py). */
export const whoOf = ({ name, email }: { name: string; email?: string }) =>
  !email ? name : name === email || name === email.split("@")[0] ? email : `${name} (${email})`;

const REGION = "(?!cn-)[a-z]{2}-[a-z]{2,12}-[0-9]";
const CLASSIC = /^(?!xn--)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.awsapps\.com$/;
const REGIONAL = new RegExp(`^ssoins-[0-9a-z]{8,32}\\.(portal\\.${REGION}\\.app\\.aws|${REGION}\\.portal\\.amazonaws\\.com)$`);
/** What was typed as an https address without a port, a user name or a password; null for anything else. "https://" may be left out. */
function httpsAddress(text: string): URL | null {
  let u: URL;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : "https://" + text); } catch { return null; }
  return u.protocol !== "https:" || u.port || u.username || u.password ? null : u;
}
/** The address of an AWS sign-in page, or "" for anything else: https, no port, no user name or password, one of AWS's three hosts. It is
 *  built again from the host alone, so nothing else that was typed is kept or opened. Look-alike letters (a name in xn--) are refused too. */
export function portalAddress(typed: unknown): string {
  if (typeof typed !== "string") return "";
  const u = httpsAddress(typed.trim());
  if (!u) return "";
  if (CLASSIC.test(u.hostname) && /^\/start(\/|$)/.test(u.pathname)) return `https://${u.hostname}/start`;
  return REGIONAL.test(u.hostname) ? `https://${u.hostname}/` : "";
}

/** One account's own sign-in page, built again from its host: a number or a name in front of signin.aws.amazon.com. */
const OWN = /^(?!xn--)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.signin\.aws\.amazon\.com$/, GENERAL = /^(?:(?:[a-z]{2}(?:-[a-z]+)+-\d\.)?(?:signin|console)\.aws|aws)\.amazon\.com$/;
/** What kind of address was typed as "the address you use to sign in to AWS". Only AWS's own are taken, by their host. */
export type SignInAddress = { kind: "none" | "bad" | "general" } | { kind: "portal"; link: string } | { kind: "account"; signin: string; number?: string; name?: string };
/** Sorts what was typed; an address that is not AWS's is "bad" and is never opened. */
export function signInAddress(typed: string): SignInAddress {
  const text = typed.trim(), link = portalAddress(text);
  if (!text) return { kind: "none" };
  if (link) return { kind: "portal", link };
  const u = httpsAddress(text);
  if (!u) return { kind: "bad" };
  if (GENERAL.test(u.hostname)) return { kind: "general" };
  const own = OWN.exec(u.hostname)?.[1];
  return own ? { kind: "account", signin: `https://${own}.signin.aws.amazon.com/console`, ...(isAccount(own) ? { number: own } : { name: own }) } : { kind: "bad" };
}

/** In the browser: what an older console kept, or one without its server's part (setup/kept.ts). */
export const PLACE = "tw_sign_in_place";
/** A separate account is made for Tidewater. */
export type Apart = "tools";
/** What the person said about a separate account. It is kept with the place. */
export const WAYS = ["have", "new", "none"] as const;
/** link: the address of the person's AWS sign-in page. Checked each time it is read, as signin is, one account's own sign-in page. */
export interface Place { fits: Fits | null; page: PageName | ""; apart?: Apart | null; link?: string | null; signin?: string | null; way?: (typeof WAYS)[number] | null; /** The region every tool uses. */ region?: string | null;
  /** The account that has IAM Identity Center. */ main?: string | null; part?: Part | null }
/** AWS sign-in in the first setup. now: on its way. later: put off. */
export type Part = "now" | "later";

/** A kept place before it is checked. */
type Raw = Partial<Record<keyof Place, unknown>> | null;
/** Takes only what is well-formed out of a kept place, so an address or number changed by hand is never used. */
function placeOf(p: Raw): Place {
  const own = typeof p?.signin === "string" ? signInAddress(p.signin) : null;
  return { fits: FITS.find((f) => f === p?.fits) ?? null, page: isPage(p?.page) ? p.page : "", apart: p?.apart === "tools" ? "tools" : undefined, link: portalAddress(p?.link) || undefined,
    signin: own?.kind === "account" ? own.signin : undefined, way: WAYS.find((w) => w === p?.way), region: typeof p?.region === "string" && new RegExp(`^${REGION}$`).test(p.region) ? p.region : undefined,
    main: typeof p?.main === "string" && isAccount(p.main) ? p.main : undefined, part: (["now", "later"] as const).find((x) => x === p?.part) };
}
/** The place this browser keeps; an unreadable one is as none. */
export function placeInBrowser(): Place {
  try { return placeOf(JSON.parse(stored(PLACE) ?? "null") as Raw); } catch { return { fits: null, page: "" }; }
}
/** Where they are, from the server's copy (setup/kept.ts), else from this browser. */
export const placeNow = (): Place => { const k = keptNow(); return k ? placeOf(k) : placeInBrowser(); };
/** Keeps a part of the place: on the server, or in this browser where the server has no such part. */
export const keepPlace = (p: Partial<Place>) => { if (!keepSetup(p)) keep(PLACE, JSON.stringify({ ...placeNow(), ...p })); };
/** The sign-in part is over. Which account the tools go in is still needed, and so is the address of the AWS sign-in page (usePortal).
 *  setupGoesOn: more pages of the first setup follow. `fits` stays then: it says how many pages the way had, and "Step n of N" counts them. */
export const forgetPlace = (setupGoesOn = false) => {
  const over: Partial<Place> = { page: "", part: null, ...(setupGoesOn ? {} : { fits: null }) };
  if (keepSetup(over)) return;
  const rest = { ...placeNow(), ...over };
  keep(PLACE, null);
  if (Object.values(rest).some(Boolean)) keepPlace(rest);
};
/** The address is not to be used any more. */
export const forgetPortal = () => { if (placeNow().link) keepPlace({ link: undefined }); };
/** Signed out: this browser has it no longer. The server keeps it for the next sign-in. */
export const forgetHere = () => { dropCopy(); forgetPortal(); };

/** The address of the person's AWS sign-in page, for an admin on the setup's pages. "Confirm on AWS" needs it too, also for a tool that is
 *  added later, so it is kept with the account. */
export function usePortal(): string | undefined {
  const me = useMe().data;
  useKept(asksSetup(me));
  const link = isTeam(me) && !me?.sample ? placeNow().link ?? undefined : undefined;
  const gone = !!useSignInChoice(!!link).data?.from_settings;   // a company's own sign-in, from the settings file
  useEffect(() => { if (gone) forgetPortal(); }, [gone]);
  return gone ? undefined : link;
}

/** The page to carry on at: as far as this person got, never past what the server has. */
export function carryOn(v: IdentityCenter, p: Place = placeNow()): string {
  const late = p.page === "maps" || p.page === "group" || p.page === "assign" || p.page === "test";
  if (v.file_saved) {
    if (v.tested) return v.tested.groups.length ? "/sign-in/admins" : "/sign-in/test";
    return "/sign-in/" + (late || p.page === "add" ? p.page : "maps");   // AWS's file is given in the middle of "add": its last steps may still be to do
  }
  if (late) return "/sign-in/add";
  if (p.page) return "/sign-in/" + p.page;
  return v.base && !v.on ? "/sign-in/add" : "/sign-in/how";
}
