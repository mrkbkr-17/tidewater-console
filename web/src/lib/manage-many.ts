import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { at } from "@/lib/addresses";
import { getJson, postJson, putJson } from "@/lib/api";
import { NOTHING, type Across, type Pick } from "@/lib/pick-across";
import { settingsPath, type FieldDef, type ListFile } from "@/lib/plugins";

// Letting a tool manage some or all of what is in AWS already (contract section 5, "Managing some or all of what is there"). The tool sends the
// numbers, the names and the reasons; it searches and pages every list. First user: Tidewater S3's buckets.

type Values = Record<string, unknown>;
/** One page of a list the server cuts into pages. */
export interface PageOf<T> { total: number; page: number; pages: number; from: number; to: number; rows: T[] }
export interface ManyForm { kind: "form"; title?: string; fields: FieldDef[] }

/** What happens to buckets made from now on: the person is asked each time, or they are managed with these answers. */
export interface Later { mode: "choose" | "manage"; since: string | null; answers: Values | null; may: boolean; why: string | null; last: { at: string; text: string } | null; form: ManyForm }
export interface ManyCards {
  /** "none": the tool has no such pages, or can't do this now. "view": it may only look, so there is nothing else in the answer. */ state: "ok" | "never" | "old" | "none" | "view";
  /** Whether a look for buckets can be started here, and whether one is on its way. A tool from before this sends none. */ check?: { may: boolean; running: boolean };
  managed: number; can_choose: number; cannot: number;
  run: { state: RunState; done: number; of: number; failed: number } | null; later: Later | null;
  /** How many buckets there is something to know about. A tool from before this sends none. */ notes?: number;
}
/** What to do about a bucket that cannot be managed. */
export interface Help { title: string; line: string; steps: string[] }
export interface ManyRow { bucket: string; region?: string; made?: string; reason?: string; why?: string; help?: Help }
export interface ManyList extends PageOf<ManyRow> { state: string; counts: { off: number; cant: number } }
/** A bucket there is something to know about, and why. `alone`: it can be chosen on its own. */
export interface NoteRow { bucket: string; region?: string; managed: boolean; reason: string; alone?: boolean }
/** `all`: how many there are without the search. */
export interface ManyNotes extends PageOf<NoteRow> { state: string; all: number; file?: ListFile }
export interface FormAnswer { count: number; all: boolean; /** Exactly one was chosen: the form it has had all along. */ one: { bucket: string; form: string } | null; form?: ManyForm }

/** Buckets left out of a plan for the same reason. */
export interface LeftGroup { reason: string; why: string; count: number; buckets: string[] }
/** All that a plan leaves out: how many, and the first names for each reason. */
export interface LeftOut { total: number; groups: LeftGroup[] }
export interface LeftRow { bucket: string; region?: string; why: string }
/** What one bucket gets, and what it has already and keeps. */
export interface PlanRow { bucket: string; region?: string; adds: string[]; keeps: { key: string; value: string }[] }
interface PlanAt { plan: string; read: { done: number; of: number }; message?: string | null }
export interface PlanReady extends PlanAt {
  state: "ready"; all: boolean; count: number; tags: { key: string; value: string; added: number; kept: number }[]; own_tags: { key: string; value: string }[];
  cost?: { text: string } | null; buckets: PageOf<PlanRow>; left_out: LeftOut;
}
/** A plan: still being read, stopped, or ready to be looked at. */
export type ManyPlan = (PlanAt & { state: "reading" }) | (PlanAt & { state: "stopped" }) | PlanReady;

/** How far a run is. */
export type RunState = "running" | "done" | "stopped";
/** One bucket that did not work; `again`: trying it once more can help. */
export interface Failed { bucket: string; why: string; what?: string; again: boolean }
export interface ManyRun {
  run: string; state: RunState; of: number; done: number; failed: number; message: string | null;
  waiting?: number; /** How many "Try again" sends. */ again?: number; /** For one of them it isn't known whether it was saved. */ unsure?: boolean;
  all?: boolean; later?: Later["mode"]; problems?: PageOf<Failed>;
  /** What the plan of this run left out, once it has ended. A tool from before this sends none. */ left_out?: LeftOut;
}

const api = (tool: string, rest = "") => `${at.tool(tool)}/manage-many${rest}`;
const asked = (ask: Record<string, string | number>) => {
  const q = new URLSearchParams(Object.entries(ask).filter(([k, v]) => v && !(k === "page" && v === 1)).map(([k, v]) => [k, String(v)])).toString();
  return q ? `?${q}` : "";
};
const plan = (id: string) => `/plan/${encodeURIComponent(id)}`;

/** The pages, under the tool's settings. */
export const manyPath = (tool: string, rest = "") => `${settingsPath(tool)}/manage${rest && `/${rest}`}`;
/** The form for all of them, straight from the card. */
export const allPath = (tool: string) => `${manyPath(tool, "form")}?all=1`;
/** The plan is not in the path: "Leave out" makes a new one, and the page then stays where it is. */
export const checkPath = (tool: string, id: string, now = "") => { const p = new URLSearchParams(now); p.set("plan", id); return `${manyPath(tool, "check")}?${p}`; };

/** The keys these answers are kept under; all begin the same, so all of one tool can be read again at once. */
export const manyKey = (tool: string, ...rest: unknown[]) => ["manage-many", tool, ...rest];
export const planKey = (tool: string, id: string, q = "", page = 1) => manyKey(tool, "plan", id, q, page);
export const runKey = (tool: string, page = 1) => manyKey(tool, "run", page);

/** How often a page that shows how far something is asks again. */
const CHECK_MS = 1_000, RUN_MS = 2_000, CARDS_MS = 5_000;

/** The cards in the tool's settings. While a run or a check is on its way they are read every few seconds. */
export const useManyCards = (tool: string, enabled: boolean) => useQuery({ queryKey: manyKey(tool, "cards"), enabled: enabled && !!tool, retry: false,
  queryFn: () => getJson<ManyCards>(api(tool)), refetchInterval: (s) => (s.state.data?.run?.state === "running" || s.state.data?.check?.running ? CARDS_MS : false) });

/** Has the tool look for buckets now. The answer is the cards. */
export const lookForMore = (tool: string) => postJson<ManyCards>(api(tool, "/check"), {});

/** One page of the buckets that are not managed, or that cannot be. The page before stays while the next is read. */
export const useManyList = (tool: string, filter: "off" | "cant", q: string, page: number, enabled: boolean) => useQuery({
  queryKey: manyKey(tool, "list", filter, q, page), enabled, retry: false, placeholderData: keepPreviousData,
  queryFn: () => getJson<ManyList>(api(tool, `/list${asked({ filter, q, page })}`)) });

/** One page of the buckets there is something to know about. */
export const useManyNotes = (tool: string, q: string, page: number, enabled: boolean) => useQuery({
  queryKey: manyKey(tool, "notes", q, page), enabled, retry: false, placeholderData: keepPreviousData,
  queryFn: () => getJson<ManyNotes>(api(tool, `/notes${asked({ q, page })}`)) });

/** Read once: a form asked for again would change under what is being typed. */
export const useManyForm = (tool: string, pick: Pick | null) => useQuery({ queryKey: manyKey(tool, "form", pick), enabled: !!pick, retry: false, staleTime: Infinity, gcTime: 0,
  queryFn: () => postJson<FormAnswer>(api(tool, "/form"), { pick }) });

/** Asks for a plan for what is ticked. Nothing changes in AWS. */
export const makePlan = (tool: string, pick: Pick, fields: Values) => postJson<ManyPlan>(api(tool, "/plan"), { pick, fields });
/** One page of a plan; asked again each second while the tool still reads the buckets. */
export const useManyPlan = (tool: string, id: string, q: string, page: number, enabled: boolean) => useQuery({
  queryKey: planKey(tool, id, q, page), enabled, retry: false, placeholderData: keepPreviousData,
  queryFn: () => getJson<ManyPlan>(api(tool, plan(id) + asked({ q, page }))), refetchInterval: (s) => (s.state.data?.state === "reading" ? CHECK_MS : false) });
/** One page of the buckets a plan leaves out. */
export const useLeftOut = (tool: string, id: string, page: number) => useQuery({ queryKey: manyKey(tool, "left-out", id, page), retry: false, placeholderData: keepPreviousData,
  queryFn: () => getJson<PageOf<LeftRow>>(api(tool, `${plan(id)}/left-out${asked({ page })}`)) });
/** Takes one bucket out: the answer is a new plan without it. */
export const leaveOut = (tool: string, id: string, bucket: string) => postJson<ManyPlan>(api(tool, `${plan(id)}/leave-out`), { bucket });

/** Carries out a plan. `count` is how many buckets the person saw and said yes to; it goes with the call for the tool to compare. */
export const startRun = (tool: string, id: string, count: number) => postJson<ManyRun>(api(tool, "/run"), { plan: id, count });
/** Tries the ones that did not work once more. */
export const runAgain = (tool: string, run: string) => postJson<ManyRun>(api(tool, "/run/again"), { run });
/** How a run goes, a page at a time; asked again while it runs. */
export const useManyRun = (tool: string, page: number, enabled: boolean) => useQuery({ queryKey: runKey(tool, page), enabled, retry: false, placeholderData: keepPreviousData,
  queryFn: () => getJson<ManyRun>(api(tool, `/run${asked({ page })}`)), refetchInterval: (s) => (s.state.data?.state === "running" ? RUN_MS : false) });

/** What is ticked, kept beside the answers: each step is a page of its own, and Back must find the ticks. A reload starts without them. */
export function usePicked(tool: string): [Across, (a: Across) => void] {
  const qc = useQueryClient(), queryKey = manyKey(tool, "picked");
  const { data } = useQuery<Across>({ queryKey, queryFn: () => NOTHING, enabled: false, initialData: NOTHING, staleTime: Infinity });
  return [data, (a) => { qc.setQueryData(queryKey, a); }];
}

/** Saves what happens to buckets made from now on. */
export const saveLater = (tool: string, mode: Later["mode"], fields?: Values) => putJson<Later>(api(tool, "/later"), { mode, ...(fields ? { fields } : {}) });
