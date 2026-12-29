import { useQuery } from "@tanstack/react-query";
import { getJson, postJson } from "@/lib/api";
import type { PluginInfo } from "@/lib/plugins";
import { CONNECT_STEP, type FirstRunState, type Step } from "@/pages/first-run/state";
import { isAccount } from "@/pages/sign-in/state";
import { T } from "./words";

// Which tools the person chose in the first setup, and which is next. The server keeps it (GET and POST /api/v1/setup/tools, "picked"
// and "next"). A server that does not say `picked` has no such part, and /first-run is then as it was before.

/** Where the server keeps which tools were chosen. */
export const SETUP_TOOLS = "/api/v1/setup/tools";
/** The key it is kept under in the page's store of answers. */
export const TOOLS_KEY = ["setup-tools"];
/** What is kept: the tools in the order they were ticked, and the one to turn on next. */
export interface Chosen { picked: string[]; next: string | null }
/** The server's answer. Without `picked` it is a server that keeps no choice. */
export interface SetupTools { picked?: string[] | null; next?: string | null; /** This part of the first setup is still to be answered, or its tools turned on. */ first_setup?: boolean; tools?: Record<string, { on?: boolean | null; /** As a person sees it. */ name?: string; /** As in ToolView. */ old_stack?: string } | null> }
/** Reads which tools were chosen, and which are on. */
export const useSetupTools = (enabled: boolean) =>
  useQuery({ queryKey: TOOLS_KEY, enabled, retry: false, queryFn: () => getJson<SetupTools>(SETUP_TOOLS) });
/** Keeps the choice of tools. */
export const saveTools = (chosen: Chosen) => postJson<Pick<SetupTools, "picked" | "next" | "first_setup">>(SETUP_TOOLS, chosen);

/** S3's older id in this console, as the one in the list of tools. */
export const known = (id: string) => (id === "buckets" ? "s3" : id);

/** One of the tools with a name and a line of its own here (words.ts). */
export const offered = (tool: string) => tool === "buckets" || tool in T.tools;

/** The tools' own step that turns them on from the first setup (docs/tool-steps.md). */
export const TURN_ON = "turn-on";
/** A tool as the setup offers it. */
export interface Offer { /** The tool's id in this console. */ id: string; name: string; line: string; step: string; on: boolean; /** It has a page of its own: its setup file has a link that leads back. */ page: boolean; /** Only that page, and no step (OwnPage.tsx). */ own?: boolean }

/** The tools that can be chosen: every one installed that has a step that connects it, or a page of its own for that. Those with words of their own (T.tools) come first, in
 *  that order; any other has its own name. */
export function offers(plugins: PluginInfo[], said: SetupTools, run?: FirstRunState): Offer[] {
  const order = Object.keys(T.tools);
  const place = (p: PluginInfo) => { const n = order.indexOf(known(p.id)); return n < 0 ? order.length : n; };
  return [...plugins].sort((a, b) => place(a) - place(b)).flatMap((p) => {
    const its = [CONNECT_STEP, TURN_ON].find((s) => p.setup_steps?.some((x) => x.id === s) || run?.steps?.some((x) => x.tool === p.id && x.id === s)), step = its ?? (p.setup_page === true ? TURN_ON : undefined);
    if (!step) return [];
    const [name, line] = Object.hasOwn(T.tools, known(p.id)) ? T.tools[known(p.id)] : [said.tools?.[p.id]?.name || p.section?.label || p.name, ""];
    const done = run?.steps?.some((x) => x.tool === p.id && x.id === step && x.state === "done");
    return [{ id: p.id, name, line, step, page: p.setup_page === true, on: said.tools?.[p.id]?.on === true || !!done, ...(its ? {} : { own: true }) }];
  });
}

/** The step as the pages that draw it know one. The list of steps leaves out a tool that has a page of its own. */
export const stepOf = (o: Offer, run?: FirstRunState): Step =>
  run?.steps?.find((s) => s.tool === o.id && s.id === o.step && s.state !== "done")
  ?? { tool: o.id, tool_name: o.name, menu: o.name, id: o.step, title: o.name, description: "", skippable: false, fields: [], state: "pending", made: [] };

/** Another AWS account than the one wanted (tidewater_console/tool_steps/account_check.py): nothing was connected. entered: none after "No, use
 *  another account". connected: none for a pasted value, whose account the server never says. */
export interface OtherAccount { entered?: string; connected?: string; /** `entered` is the account another tool is connected in: the only one for every later tool. */ fixed?: boolean; /** That stack's page in AWS, and the stack's name, when they are known. */ link?: string; stack?: string }
/** The stack in that account, by AWS's own value. account: not for a pasted value. link: AWS's list of stacks with it in. */
export interface LeftStack { region: string; stack: string; link?: string; account?: string }
const number = (v: unknown) => (typeof v === "string" && isAccount(v) ? v : undefined);
/** AWS's list of stacks with one in it, as the server writes it (account_check.py), and nothing else. Narrower than awsStacksUrl (lib/plugins.ts) on
 *  purpose: the stack's name is read out of it. */
const STACK_PAGE = /^https:\/\/[a-z0-9-]+\.console\.aws\.amazon\.com\/cloudformation\/home\?region=[a-z0-9-]+#\/stacks\?filteringText=([A-Za-z][A-Za-z0-9-]*)$/;
/** An answer's `other_account` and `other_stack`. */
export function readOther(raw: unknown, stack?: unknown): OtherAccount | undefined {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const entered = number(o.entered), connected = number(o.connected);
  const at = typeof stack === "string" ? STACK_PAGE.exec(stack) : null;
  return entered || connected ? { ...(entered ? { entered } : {}), ...(connected ? { connected } : {}), ...(o.fixed === true ? { fixed: true } : {}), ...(at ? { link: at[0], stack: at[1] } : {}) } : undefined;
}
/** An answer's `left_stack`. */
export function readLeft(raw: unknown): LeftStack | undefined {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>, account = number(o.account);
  if (typeof o.region !== "string" || !/^[a-z0-9-]+$/.test(o.region) || typeof o.stack !== "string" || !/^[A-Za-z][A-Za-z0-9-]{0,127}$/.test(o.stack)) return undefined;
  return { region: o.region, stack: o.stack, ...(typeof o.link === "string" && STACK_PAGE.test(o.link) ? { link: o.link } : {}), ...(account ? { account } : {}) };
}