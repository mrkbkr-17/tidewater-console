import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { CatalogTool } from "@/components/blocks/tool-catalog";
import { getJson, postJson } from "@/lib/api";
import type { PluginInfo, PluginList } from "@/lib/plugins";
import { isTeam } from "@/lib/queries";
import type { Me } from "@/lib/types";

// A tool's own page (docs/console-plugins.md, "The tool's page and its setup in seven steps"): whether it is on, its words,
// and where its setup stands. The server keeps the place (tidewater_console/tool_steps/tool_page_api.py).

/** A title and its sentence. */
export interface Line { title: string; text: string }
/** A bold name and one line, which may be "". */
export interface Named { name: string; text: string }
/** One answer to "What may it do?". */
export interface Level extends Line { value: string; allows: string; suggested: boolean;
  /** What it may do, one by one, with the sentence above and under it. An older tool sends none, and `text` is all there is. */ list?: Named[]; lead?: string; end?: string; /** What this level costs, in one line. */ cost?: string; /** What it asks for, such as folders. */ asks?: Ask[] }
export interface Ask { key: string; kind: "list" | "toggle"; label: string; line: string; required: boolean; /** A list's. */ placeholder?: string; max?: number }
/** What the person answered to what a level asks for, by key. */
export type Answers = Record<string, string[] | boolean>;
/** One thing looked at after connecting; `ok` null: not known. */
export interface Check { ok: boolean | null; title: string; text: string; exact: string }
/** The tool's own words, as the server checked them. */
export interface PageWords {
  on: boolean; name: string; /** "servers" */ things: string; shows: string; levels: Level[]; stack: string; file: string;
  does: { can: Line[]; cannot: Line[]; made: { what: string; cost: string; name: string }[]; monthly: string; undo: string; rules: string };
  region: { question: string; lead: string };
  /** What Tidewater never does, and what AWS itself allows. An older tool sends neither. */ never?: Named[]; aws?: string[];
  /** Only while it is on; the account and region for the owner only. */
  level?: string; account?: string; region_now?: string;
  /** The tick "Also let it make a warehouse" stands beside the levels. */ makes?: boolean; /** While it is on: AWS was given that. */ make?: boolean; /** What its level was answered with; for the owner only. */ answers_now?: Answers;
  /** The tool's own last step, a page of it, opened right after it is connected. */ last?: string;
}
/** Where its setup stands; for the owner only. */
export interface Place {
  begun: boolean; /** Set up from the first setup: AWS's link leads back there. */ first?: boolean; /** Changing what a tool that is on may do. */ change: boolean; step: number; level: string; make?: boolean; path: string; region: string;
  /** The setup file was downloaded. */ got: boolean; tries: Line[]; done: boolean; checks: Check[] | null;
  /** AWS's value is here. */ back: boolean; /** Not sent for a pasted value that has not matched. */ account?: string; stack?: string; /** Its account is the one entered in the first setup, typed beside it, or said yes to: nothing is asked. */ account_checked?: boolean;
  /** No number is known to compare a pasted value with: it is typed beside it. */ type_account?: boolean;
  /** To what the level asks for, and the tool's no to them, both by key. */ answers?: Answers; problems?: Record<string, string>;
}
/** A tool's own page: its words, and where its setup stands. */
export interface ToolView { tool: string; page: PageWords; runs: boolean; state: Place | null; /** Where the tool that was connected first is; tool: its id in the list of tools. */ known?: { account?: string; region?: string; tool?: string; name?: string }; open?: string; /** The stack an early try of this tool left in AWS (ledger.py, old_stack). */ old_stack?: string;

  /** Another account answered than the one entered: nothing was connected. The server's words for it: state.ts, readOther. */ other_account?: unknown; other_stack?: unknown }
/** on: null is not known just now. step: its setup stopped there. */
export interface ToolStates { tools: Record<string, { on: boolean | null; name?: string; step?: number; /** Known once its page was read here. */ change?: boolean }>; runs: boolean }

const API = "/api/v1/setup/tools";
/** Where the server answers for a tool's own page. */
export const toolApi = (tool: string) => `${API}/${encodeURIComponent(tool)}`;
/** That page in the console. */
export const toolPath = (tool: string) => `/tools/${encodeURIComponent(tool)}`;
/** Its setup in the console. */
export const toolSetupPath = (tool: string) => `${toolPath(tool)}/setup`;
const ALL = ["tool-states"];
const viewKey = (tool: string) => ["tool-view", tool];

/** Which tools with a page of their own are on. Asked only when there is one. */
export function useToolStates(me?: Me, list?: PluginList) {
  return useQuery({ queryKey: ALL, enabled: !!me && !!list?.plugins.some((p) => p.setup_page), retry: false, refetchInterval: 60_000,
    queryFn: () => getJson<ToolStates>(API) });
}
/** The tools that wait to be turned on: installed, and known to be off. */
export const offTools = (states?: ToolStates): ReadonlySet<string> =>
  new Set(Object.entries(states?.tools ?? {}).filter(([, t]) => t?.on === false).map(([id]) => id));

/** What one tool said of itself holds for the menu and Home at once, not in a minute. */
function learn(qc: QueryClient, v: ToolView): ToolView {
  qc.setQueryData<ToolStates>(ALL, (old) => {
    const s = v.state;
    const half = s?.begun && !s.change && !s.done ? { step: s.step } : {};
    return { runs: v.runs, tools: { ...old?.tools, [v.tool]: { on: v.page.on, name: v.page.name, change: s?.change, ...half } } };
  });
  return v;
}
/** One tool's page. every: how often it is read again while it is on the screen (the setup may be moved on in another tab). */
export function useToolView(tool: string, enabled = true, every: number | false = false) {
  const qc = useQueryClient();
  return useQuery({ queryKey: viewKey(tool), enabled: enabled && !!tool, retry: false, staleTime: 0, refetchInterval: every, refetchOnWindowFocus: "always",
    queryFn: async () => learn(qc, await getJson<ToolView>(toolApi(tool))) });
}
/** One press. The answer is the tool's page as it is now. */
export function usePress(tool: string) {
  const qc = useQueryClient();
  return async (action: string, input: Record<string, unknown> = {}): Promise<ToolView> => {
    await Promise.all([qc.cancelQueries({ queryKey: viewKey(tool) }), qc.cancelQueries({ queryKey: ALL })]);
    const v = learn(qc, await postJson<ToolView>(toolApi(tool), { action, input }));
    qc.setQueryData(viewKey(tool), v);
    if (v.state?.done) void qc.invalidateQueries({ queryKey: ["plugins"] });
    return v;
  };
}

/** The tools of the list that have a page here before they are installed. For the console team, who can add them; sample mode adds none. */
export const listedTools = (me: Me | undefined, tools?: CatalogTool[]): CatalogTool[] =>
  (isTeam(me) && !me?.sample ? (tools ?? []).filter((t) => t.page).sort((a, b) => (a.place ?? 0) - (b.place ?? 0)) : []);
/** The id a listed tool goes by in an address: the plugged-in tool's when it is here. */
export const listedId = (t: CatalogTool, plugins: PluginInfo[] = []) =>
  plugins.find((p) => t.ids?.includes(p.id))?.id ?? t.ids?.[0] ?? t.id;
/** "Amazon EC2" is "EC2" in the menu. */
export const menuName = (name: string) => name.replace(/^Amazon /, "");
