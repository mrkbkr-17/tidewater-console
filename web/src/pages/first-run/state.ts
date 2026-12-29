import { useQuery } from "@tanstack/react-query";
import { getJson } from "@/lib/api";
import { isTeam } from "@/lib/queries";
import type { Me } from "@/lib/types";

/** The step that connects AWS in one visit (tidewater_console/tool_steps/connect_step.py). */
export const CONNECT_STEP = "aws-connect";

// Where the first run stands, as the server keeps it (docs/tool-steps.md). Kept apart from the page so the sign-in nudge
// can ask without loading the page itself.

/** One tool's setup step. */
export interface Step {
  tool: string; tool_name: string; /** The tool's name in the menu. */ menu?: string; id: string; title: string; description: string; skippable: boolean;
  fields: unknown[]; state: "pending" | "done" | "skipped" | "partly-done"; made: string[];
}
/** How far the whole setup is. waiting: installed tools whose steps are not known, as they do not answer yet or this console refuses them. */
export interface FirstRunState {
  phase: "setup-code" | "owner" | "steps" | "done";
  setup?: string;
  console_steps?: { id: string; state: string }[];
  steps?: Step[];
  waiting?: { tool: string; name: string; why: "waiting" | "refused" }[];
  current?: { tool: string; id: string } | null;
  pending?: number;
}
/** The setup steps on the server. */
export const FIRST_RUN = "/api/v1/setup/steps";
/** One step's own address there, for its page and every press on it. */
export const stepUrl = (s: { tool: string; id: string }) => `${FIRST_RUN}/${encodeURIComponent(s.tool)}/${encodeURIComponent(s.id)}`;
/** The server has no step left, and no installed tool that may still bring one. */
export const setupOver = (run?: FirstRunState) => run?.phase === "done" && !run.waiting?.length;

/** Whether to ask where setup stands: on the console team, not a sample, and the one who may run it (any other gets a refusal). */
export const asksSetup = (me?: Me) => isTeam(me) && !me?.sample && me?.runs_setup !== false;

/** fresh: an answer this young (ms) is not asked for again when a page opens. */
export function useFirstRun(enabled = true, fresh = 0) {
  return useQuery({ queryKey: ["first-run"], queryFn: () => getJson<FirstRunState>(FIRST_RUN), enabled, staleTime: fresh });
}

/** A step still to do. */
export const waits = (s: Step) => s.state === "pending" || s.state === "partly-done";
/** A tool's own next step. Steps come in each tool's order, so the first that waits can be done now, whatever waits in another tool. */
export const nextOf = (steps: Step[] | undefined, tool: string) => steps?.find((s) => s.tool === tool && waits(s));

/** A tool whose setup is still to do: its menu name, its own next step, and whether that step is the connection to AWS. */
export interface SetupLeft { tool: string; menu: string; step: string; aws: boolean; /** No tool's own: the first setup itself is still open, or only the console was set up. */ start?: "open" | "none"; /** The page its button opens, when that is not the step itself. */ to?: string; /** Other words than for a tool. */ said?: string; button?: string; /** The line under it. */ why?: string; /** A second button beside the first. */ beside?: "drop" | "mail" }
const NONE: SetupLeft[] = [];

/** Every tool with a setup step still to do, for the person who may do them, in setup's order. Empty: none, not known, or
 *  not this person's to finish (only the owner may run setup). */
export function useSetupLeft(me?: Me): SetupLeft[] {
  const run = useFirstRun(asksSetup(me));
  if (run.data?.phase !== "steps") return NONE;
  const steps = run.data.steps ?? [];
  return [...new Set(steps.map((s) => s.tool))].flatMap((tool) => {
    const s = nextOf(steps, tool);
    return s ? [{ tool, menu: s.menu ?? s.tool_name, step: s.id, aws: s.id === CONNECT_STEP }] : [];
  });
}
