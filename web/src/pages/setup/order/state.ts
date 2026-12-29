import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { ApiError, getJson, patchJson } from "@/lib/api";
import { usePlugins } from "@/lib/plugins";
import { useMe } from "@/lib/queries";
import type { Line, Level, Named } from "@/lib/tool-page";
import { asksSetup, useFirstRun } from "@/pages/first-run/state";
import { CHOICES, CHOICES_KEY, readChoices, FACTS, regionFrom, toolsAnswered, useChoices, useToolFacts, Y, type Changes, type Choices } from "@/pages/setup/choices";
import { known, offers, TOOLS_KEY, useSetupTools, type Offer, type SetupTools } from "@/pages/setup/tools/state";
import { T } from "@/pages/setup/tools/words";
import { budgetIn } from "@/pages/setup/ledger/state";
import { LEDGER } from "@/lib/ledger";
import { useKept } from "@/pages/setup/kept";
import { isAccount, placeNow, useAwsAccount, useSignInChoice, type SignInChoice } from "@/pages/sign-in/state";

// The order of the first setup (the whole list is in setup/path.ts): how to sign in, the AWS account, AWS sign-in when
// it was chosen, then the tools, "Check your choices", and one visit to AWS for each tool. What was chosen is kept by the server (setup_choices/), so the place is worked out from it each time and holds over a closed page, a
// restart and a trip to AWS. A server without that part has the order of before: useOrder().choices is null then.

/** The server's answer about which chosen tools are installed. */
export const INSTALL = "/api/v1/setup/tool-install";
export { CHOICES, CHOICES_KEY, FACTS, useChoices, useToolFacts as useFacts, type Choices };
/** What a page of the setup may change in the kept choices. */
export type Change = Changes;
/** What a tool says about itself before it is connected: its levels, and what Tidewater can and can't do with it. */
export interface Fact { id: string; name: string; line?: string; levels: Level[]; can: Line[]; cant: Line[]; never?: Named[]; aws?: string[]; /** It has the tick "Also let it make a warehouse". */ makes?: boolean; region?: { question?: string; lead?: string } }
/** Whether this computer can install tools by itself (`here`), whether it is doing so, and how far each one is. */
export interface Install { here: boolean; running: boolean; tools: { id: string; state: string }[] }

/** Keeps an answer on the server and gives back the choices as they are now, which every page then has. */
export async function change(qc: QueryClient, what: Change): Promise<Choices | null> {
  const now = readChoices(await patchJson(CHOICES, what));
  if (now) qc.setQueryData(CHOICES_KEY, now); else await qc.refetchQueries({ queryKey: CHOICES_KEY });
  if (what.tools && !what.tools.length) qc.setQueryData<SetupTools>(TOOLS_KEY, (old) => old && { ...old, picked: [] });   // "Skip for now" is an answer too
  return qc.getQueryData<Choices | null>(CHOICES_KEY) ?? null;
}
/** Whether two ids are one tool: S3 has an older one. */
export const sameTool = (a: string, b: string) => known(a) === known(b);
/** A tool's name for people: ours, else its own, else its id. */
export const nameOf = (id: string, facts?: Fact[]) => T.tools[known(id)]?.[0] ?? facts?.find((f) => sameTool(f.id, id))?.name ?? id;

/** before: the order of before goes on. account: which AWS account Tidewater manages. aws: AWS sign-in is set up. settle: "the admin account only" is kept as the way to sign in. */
export type Place = "before" | "tools" | "signin" | "account" | `may-${string}` | "check" | "install" | "settle" | "aws" | "connect";
/** What the place in the setup is worked out from. */
export interface Known { choices: Choices; signin?: SignInChoice; tools?: SetupTools; all: Offer[]; install?: Install | null; /** The number of the account Tidewater manages. */ number?: string | null }

/** The pages where something is only chosen, in order. In the first setup a tool's level, Ledger's budget and the region have none: they are
 *  under the ticked tool, and with the account. A tool that is added later has a page for its level. Never asked again: a tool that is on
 *  already, and a sign-in that only Settings changes. */
export const choosing = (c: Choices): Place[] => [...(c.later ? [] : [...(c.signin_fixed ? [] : ["signin" as const]), "account" as const]), "tools", ...(!c.later ? [] : [...c.tools.filter((id) => !c.each[id]?.on).map((id): Place => `may-${id}`)]), "check"];
/** The region every tool uses: the one chosen with the account. Without one, the one the others have, or the usual one. */
export const startRegion = (c: Choices, id?: string) => (id && c.each[id]?.on && c.each[id].region) || placeNow().region || c.each[regionFrom(c) ?? ""]?.region || "us-east-1";

/** AWS sign-in put off with "Do this later". */
export const putOff = (signin?: SignInChoice) => !!signin && !signin.on && !signin.from_settings && placeNow().part === "later";
/** Where the setup stands: the first question that has no answer yet. Worked out each time from what the server keeps, never kept itself. */
export function placeOf({ choices: c, signin, tools, all, install, number }: Known): Place {
  const isOn = (id: string) => c.each[id]?.on === true || all.some((o) => o.on && sameTool(o.id, id)), anyOn = all.some((o) => o.on) || c.tools.some(isOn);
  const answered = toolsAnswered(c, tools);
  // Set up already, or half way through on the order of before: that goes on where it was.
  if (!c.begun && !c.tools.length && signin?.first_setup !== true && (answered || anyOn || (all.length > 0 && tools?.first_setup === false))) return "before";
  if (!c.later) {
    if (!c.signin && !c.signin_fixed) return "signin";
    if (!number && !anyOn) return "account";
    if (c.signin === "aws" && signin && !signin.on && !signin.from_settings && !putOff(signin) && (signin.choice !== "password" || placeNow().part === "now")) return "aws";
  }
  if (!answered) return "tools";
  if (!c.tools.length) return !c.confirmed ? "check" : c.signin === "admin" && signin?.first_setup ? "settle" : "connect";   // only the console is set up
  if (c.tools.every(isOn)) return "connect";   // nothing is left to do, the page that says what is on
  const bare = c.tools.find((id) => !isOn(id) && !(c.each[id]?.level && c.each[id]?.region)), budget = budgetIn(c), asks = !!budget && !(budget.amount && budget.emails.length);
  const no = c.tools.find((id) => !isOn(id) && Object.keys(c.each[id]?.problems ?? {}).length);   // the tool refused an answer when it made the setup file: back to where it was given
  if (!c.later && (bare || asks || no)) return "tools";
  if (no) return `may-${no}`;
  if (bare) return `may-${bare}`;
  if (asks) return `may-${LEDGER}`;
  if (!c.confirmed) return "check";
  const there = (id: string) => install?.tools.find((t) => sameTool(t.id, id))?.state === "installed" || all.some((o) => sameTool(o.id, id));
  // One tool that is there is enough: its steps on AWS come first, and the others are installed meanwhile.
  if (!c.tools.some((id) => !isOn(id) && there(id))) return "install";
  return c.signin === "admin" && signin?.first_setup ? "settle" : "connect";
}

/** The address of a page of the setup. */
export const addressOf = (p: Place) => (p === "signin" ? "/sign-in/choose" : p === "tools" ? "/first-run#start" : p === "connect" || p === "before" || p === "aws" || p === "settle" ? "/first-run" : "/first-run#" + p);
/** The page after this one, as its button says; "" when there is none to say, and the place decides. */
export const following = (c: Choices, p: Place): Place | "" => { const all = choosing(c), n = all.indexOf(p); return n < 0 ? "check" : all[n + 1] || ""; };
/** The button's words for that page. back: the person came by "Change" and goes back to "Check your choices" after this one answer. */
export function nextWords(c: Choices, p: Place, facts?: Fact[], back?: boolean): string {
  const to = back ? "check" : following(c, p);
  return to === "signin" ? Y.next.signin : to === "account" ? Y.next.account : to === "tools" ? Y.next.tools : to.startsWith("may-") ? Y.next.tool(nameOf(to.slice(4), facts)) : c.later ? Y.next.checkOne : Y.next.check;
}
/** The page before this one; the first page has itself. */
export const before = (c: Choices, p: Place): Place => { const all = choosing(c), n = all.indexOf(p); return n < 0 ? "check" : all[Math.max(0, n - 1)]; };

/** Where the first setup stands, for the pages that draw it. */
export interface Order {
  /** Everything the place rests on is known. */ ready: boolean; error: unknown; again: () => void;
  /** null: a server without this part, or not this person's setup. */ choices: Choices | null; place: Place; all: Offer[]; said?: SetupTools; signin?: SignInChoice;
  /** The first setup is on its way in this order. */ open: boolean;
}

/** Where the first setup stands in the new order. */
export function useOrder(enabled = true): Order {
  const me = useMe(), asks = enabled && asksSetup(me.data);
  const kept = useChoices(asks), here = asks && !!kept.data;
  const signin = useSignInChoice(here), said = useSetupTools(here), plugins = usePlugins(here ? me.data : undefined), run = useFirstRun(here), spot = useKept(asks), account = useAwsAccount(here);
  const wants = here && !!kept.data?.confirmed;
  const install = useQuery({ queryKey: ["setup-tool-install"], enabled: wants, retry: false, queryFn: async () => {
    try { return await getJson<Install>(INSTALL); } catch (e) { if (e instanceof ApiError && e.status === 404) return null; throw e; }
  } });
  const rests = [signin, said, plugins, run, ...(wants ? [install] : [])];
  // Once known it stays so: what is read again later takes no page away for "Loading".
  const was = useRef(false);
  if (!me.data ? me.isError : !asks || (!kept.isPending && !spot.isPending && (!here || (!account.isPending && rests.every((q) => !q.isPending))))) was.current = true;
  const failed = [kept, ...(here ? rests : [])].find((q) => q.error && q.data === undefined);
  const choices = kept.data ?? null, all = plugins.data ? offers(plugins.data.plugins, said.data ?? {}, run.data) : [];
  const place: Place = choices ? placeOf({ choices, signin: signin.data, tools: said.data, all, install: install.data, number: isAccount(account.data?.number) ? account.data.number : null }) : "before";
  const over = place === "connect" && !!choices?.tools.every((id) => choices.each[id]?.on || all.some((o) => o.on && sameTool(o.id, id)));
  // Asked again after a failure, it is not known again: an unreadable choice must never look like a server without one, which has the order of before.
  return { ready: was.current && !(asks && kept.isPending) && !(here && account.isPending), error: asks ? failed?.error : undefined, again: () => { for (const q of [kept, ...rests]) if (q.error) void q.refetch(); },
    choices, place, all, said: said.data, signin: signin.data, open: !!choices && place !== "before" && !over };
}

/** AWS sign-in can't be set up yet: the account Tidewater manages comes first. Its own pages would lead back to where the setup stands. */
export const accountFirst = (o: Order) => o.open && (o.place === "signin" || o.place === "account");

/** Everything the place rests on, read again. */
export function useReread() {
  const qc = useQueryClient();
  return () => Promise.all([CHOICES_KEY, ["signin-choice"], ["aws-account"], ["setup-tools"], ["plugins"], ["first-run"], ["setup-tool-install"], ["setup-tool-facts"], ["tool-facts"]].map((queryKey) => qc.invalidateQueries({ queryKey })));
}
