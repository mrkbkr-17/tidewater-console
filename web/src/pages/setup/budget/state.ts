import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { ApiError, getJson, postJson } from "@/lib/api";
import { dollars as written } from "@/lib/format";
import { awsStacksUrl } from "@/lib/plugins";
import { isTeam, useMe } from "@/lib/queries";

// The optional monthly budget as the console keeps it (tidewater_console/tool_steps/budget.py). The console makes no budget and changes
// none: the person does, on AWS. Here only the amount, the addresses and, with Ledger, how the last look in AWS went.

/** The budget on the server. */
export const BUDGET = "/api/v1/setup/budget";
/** Where the pages are, and their names in order. "back" and "missing" are beside them. */
export const PAGES = "/setup/budget";
/** Ledger's tab with the budget, by its key in the tool's own list. */
export const BUDGET_TAB = "costs-budgets";

/** The budget as AWS has it. points: the percentages that send a warning. */
export interface InAws { amount: number; /** null: AWS has not worked it out yet. */ spent: number | null; points: number[]; emails: string[]; read_at: string }
/** The server's answer. */
export interface Budget {
  /** A budget can be set up here: not in the sample. */ offered: boolean;
  tool: string; account: string | null; /** The account made for Tidewater, when that is the one connected. */ account_name: string;
  state: "off" | "chosen" | "on" | "deleted";
  /** Ledger has it, on its own tab, and reads it in AWS; else it is the console's own. */ ledger: boolean; /** The file of a budget that is not in Ledger's own setup file. */ own_file: string; stack: string;
  amount: string; emails: string[]; /** The percentages that send a warning. */ points: number[]; upload: string;
  look: "found" | "not_found" | "no_answer" | null; /** Why it can't be read, in the tool's own sentence. */ look_problem: string;
  /** Only in the answer to a look that AWS answered: null, there is none. */ budget?: InAws | null;
  field_errors?: { amount?: string; emails?: string };
}

const KEY = ["budget"];
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
/** A console from before budgets, or an answer that is not one, offers none. */
function clean(raw: unknown): Budget {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Budget>;
  return { ...r, offered: r.offered === true, ledger: r.ledger === true, own_file: typeof r.own_file === "string" ? r.own_file : "", stack: r.stack || "tidewater-budget", tool: r.tool || "", account: r.account || null, account_name: typeof r.account_name === "string" ? r.account_name : "",
    points: Array.isArray(r.points) ? r.points.filter((p) => typeof p === "number") : [], state: r.state ?? "off", amount: r.amount ?? "", emails: list(r.emails),
    upload: awsStacksUrl(r.upload) ?? "", look: r.look ?? null, look_problem: r.look_problem ?? "" };
}

/** A console from before budgets has no such address. That is an answer: there are none. */
const read = () => getJson<unknown>(BUDGET).catch((e) => { if (e instanceof ApiError && e.status === 404) return {}; throw e; }).then(clean);

/** Where the budget stands, for the role Admin; nobody else is given it, and nothing is asked for them. Every page can do without an answer. */
export function useBudget(enabled = true) {
  const me = useMe().data;
  return useQuery({ queryKey: KEY, queryFn: read, enabled: enabled && isTeam(me) && !me?.sample, retry: false });
}

/** check, read: only with Ledger. The others are of the console's own budget. */
export type Action = "check" | "read" | "save" | "made" | "amount" | "gone";
/** One action of the step; every page then knows its answer. */
export async function act(qc: QueryClient, action: Action, input: { amount?: string; emails?: string[] } = {}): Promise<Budget> {
  const now = clean(await postJson<unknown>(BUDGET, { action, input }));
  // A look at the state that began before this answer is older than it, and must not come out on top.
  await qc.cancelQueries({ queryKey: KEY });
  if (!now.field_errors) qc.setQueryData(KEY, now);
  return now;
}

/** What AWS says of the budget, as the tool read it in the last minutes. */
export function useBudgetNow(enabled: boolean) {
  const qc = useQueryClient();
  return useQuery({ queryKey: ["budget-now"], queryFn: () => act(qc, "read"), enabled, retry: false });
}

/** The only address of it in AWS's guide, for when the server's own answer can't be read. */
export const IN_AWS = "https://console.aws.amazon.com/cost-management/";

/** The tool turned on just before these pages, handed from page to page (router state). */
export interface AfterTool {
  id: string;
  /** This was the first setup, so every way out leads to its last page, with this for that page to say. */ end?: object;
}
/** The first setup's last page (setup/tools/ToolsPart.tsx). */
export const LAST_PAGE = "/first-run#on";
/** Settings, Budget. */
export const SETTINGS = "/settings/budget";
/** The file's name when Ledger sends none of its own. */
export const FILE_NAME = "tidewater-budget.yaml";

const FROM = "tw_budget_from_setup";
/** The person came from the first setup's last page, so "Done" leads back there. Kept in this tab, as AWS's link loads the page anew
 *  (lib/one-window.ts). just: what that page says of the tool that was just turned on. */
export const fromSetup = {
  keep(just?: object) { try { sessionStorage.setItem(FROM, JSON.stringify({ just })); } catch { /* then Done leads to Settings */ } },
  forget() { try { sessionStorage.removeItem(FROM); } catch { /* nothing was kept */ } },
  now(): { just?: object } | null { try { return JSON.parse(sessionStorage.getItem(FROM) ?? "null"); } catch { return null; } },
};
/** AWS's link once more, now that the person is signed in: the server reads its key. An object, so that a test can put its own in its place. */
export const linkBack = { again: (key: string) => window.location.replace(`${PAGES}?key=${encodeURIComponent(key)}`) };
// As the server reads them (budget.py), so what is wrong is said before anything is sent.
const AMOUNT = /^([0-9]{1,9}|[0-9]{1,3}(?:,[0-9]{3}){1,2})(?:\.[0-9]{1,2})?$/;
/** An email address as AWS takes it. */
const EMAIL = /^[A-Za-z0-9.!#$%&'*+/=?^_`|~-]{1,64}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/;
/** The amount typed, or 0 for anything that is none. */
export function amountOf(text: string): number {
  const t = text.trim().replace(/^\$\s*/, "");
  return AMOUNT.test(t) ? Number(t.replace(/,/g, "")) : 0;
}
/** The addresses in a text, set apart by commas, semicolons or spaces. */
export const emailsOf = (text: string) => text.split(/[,;\s]+/).filter(Boolean);
/** Whether it looks like a full email address. */
export const isEmail = (text: string) => text.length <= 254 && EMAIL.test(text);
/** "$50", "$1,200.50". */
export const dollars = (n: number) => written(n, { whole: true });
/** "50%, 80% and 100%". */
export { listed } from "@/lib/format";