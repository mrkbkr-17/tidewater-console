import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, getJson, patchJson, postJson } from "@/lib/api";
import type { Answers } from "@/lib/tool-page";
import type { Fact } from "@/pages/setup/order/state";
import { known, type SetupTools } from "@/pages/setup/tools/state";
import { T } from "@/pages/setup/tools/words";

// What the person chose in the first setup. The server keeps it (tidewater_console/setup_choices/); nothing is kept in the browser.

/** The choices on the server. */
export const CHOICES = "/api/v1/setup/choices";
/** Their key among the queries. */
export const CHOICES_KEY = ["setup-choices"];
/** What was chosen for one tool. on: it is connected. */
export interface Each { level: string | null; region: string | null; /** Known once AWS's link came back. */ account: string | null; on: boolean; /** Only of a tool with the tick "Also let it make a warehouse". */ make?: boolean;
  /** Ledger with budget warnings only: "" and [] until they are given. */ budget?: Budget;
  /** Only of a level that asks for something: the answers, and the tool's no to them, by key. */ answers?: Answers; problems?: Record<string, string> }
export interface Budget { amount: string; emails: string[] }
/** All of it. mark: changes with every change, so only the list that was on the screen can be confirmed. */
export interface Choices { v: number; mark: string; admin: string; tools: string[]; signin: "admin" | "aws" | null; /** Only Settings changes it. */ signin_fixed?: boolean;
  each: Record<string, Each>; confirmed: string | null; /** Something was answered in this order; a console set up before has none. */ begun?: boolean;
  /** Installed tools that say something else now than was confirmed. */ again?: string[]; /** The first setup is over: a tool is added now. */ later?: boolean }
export interface Changes { tools?: string[]; signin?: "admin" | "aws"; each?: Record<string, { level?: string; region?: string; make?: boolean; answers?: Answers; budget?: { amount?: string; emails?: string[] } }> }
/** What "Change" is about, on "Check your choices". */
export type What = "tools" | "signin" | "account" | "region";

/** An answer that is not this part's counts as none. */
export function readChoices(raw: unknown): Choices | null {
  const c = (raw && typeof raw === "object" ? raw : {}) as Partial<Choices>;
  return c.v === 1 && typeof c.mark === "string" && Array.isArray(c.tools)
    ? { ...c, v: 1, mark: c.mark, admin: c.admin ?? "", tools: c.tools, signin: c.signin ?? null, each: c.each ?? {}, confirmed: c.confirmed ?? null } : null;
}
/** null: a server without this part, or not this person's setup. The one query for it: the box, the pages and their order read the same. */
export const useChoices = (enabled = true) => useQuery({ queryKey: CHOICES_KEY, enabled, retry: false, retryOnMount: false, queryFn: async () => {
  try { return readChoices(await getJson(CHOICES)); } catch (e) { if (e instanceof ApiError && (e.status === 404 || e.status === 403)) return null; throw e; }
} });
/** Keeps a change on the server, and here. For the pages that ask. */
export function useSaveChoices() {
  const qc = useQueryClient();
  return async (changes: Changes) => {
    const now = await patchJson<Choices>(CHOICES, changes);
    qc.setQueryData(CHOICES_KEY, now);
    return now;
  };
}
/** Tools that could not be installed, or were not confirmed again: left out, and what was confirmed for the others stays. */
export const leaveOut = (ids: string[]) => patchJson<Choices>(CHOICES, { without: ids });
/** tool: only that one, which says something else since it was installed. */
export const confirmChoices = (mark: string, tool?: string) => postJson<Choices>(CHOICES + "/confirm", { mark, ...(tool ? { tool } : {}) });

/** The question which tools has an answer, also when that is none. */
export const toolsAnswered = (c: Choices, tools?: SetupTools) => c.tools.length > 0 || !!c.confirmed || Array.isArray(tools?.picked);
/** The tools whose choices can still be changed: not on, and their setup file was not used in AWS. */
export const freeOf = (c: Choices) => c.tools.filter((id) => !c.each[id]?.on && !c.each[id]?.account);
/** The tool whose region the others take: the first that has one, else the first that is asked. */
export const regionFrom = (c: Choices): string | undefined => c.tools.find((id) => c.each[id]?.region) ?? c.tools.find((id) => !c.each[id]?.on);
/** The account another tool is on in, when there is one: a tool that is added goes there too, unless the person picks another. */
const accountFrom = (c: Choices, id: string) => c.tools.find((t) => t !== id && c.each[t]?.on && c.each[t].account);
/** That account and the name of the tool in it, for the page of a tool that is added. */
export function useSameAccount(tool: string): { number: string; name: string } | undefined {
  const c = useChoices().data, id = c ? accountFrom(c, known(tool)) : undefined;
  const named = !!id && Object.hasOwn(T.tools, id), facts = useToolFacts(!!id && !named).data;
  return id ? { number: c!.each[id].account!, name: named ? T.tools[id][0] : facts?.find((f) => f.id === id)?.name ?? id } : undefined;
}

/** What the tools say of themselves, on the server. */
export const FACTS = "/api/v1/setup/tool-facts";
/** What each tool says of itself. now: read again when the page opens, whatever is known from before (a tool installed since says it itself). */
export const useToolFacts = (enabled = true, now = false) =>
  useQuery({ queryKey: ["setup-tool-facts"], enabled, retry: false, ...(now ? { refetchOnMount: "always" as const } : {}), queryFn: async () => (await getJson<{ tools?: Fact[] }>(FACTS)).tools ?? [] });
