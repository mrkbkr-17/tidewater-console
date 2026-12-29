import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Problem } from "@/components/blocks/page-head";
import { SetupStepButton } from "@/components/blocks/plugin-kit";
import { Button } from "@/components/ui/button";
import type { PageDoc, PluginInfo } from "@/lib/plugins";
import { isTeam, useMe } from "@/lib/queries";
import { toolPage, useAwsChange, useAwsShown, useAwsTools, usePaused, W } from "@/pages/aws-connection";

// A tool that is off says so in the same way on every one of its tabs: one sentence, the button that turns it on
// at the top and in the empty box, and for someone who may not press it, who can. One rule for all tools, from what they send already:
// their status (the server marks the page: not_set_up, off_for_now) and where they stand with AWS (Settings > AWS connection).

/** Everything the page of an off tool says, by whether it was never turned on or is off for now. */
export const OFF_WORDS = {
  notOn: (n: string) => `${n} is not turned on yet.`,
  paused: (n: string) => `${n} is off for now.`,
  whoOn: "Sign in with the admin account to turn it on.",
  whoAgain: "Connect it again in Settings, AWS connection.",
  boxOn: (n: string) => `This page fills in once ${n} is turned on.`,
  boxAgain: (n: string) => `This page fills in once ${n} is connected again.`,
} as const;

/** What an off tool's page still holds from before. A note, or one fact, is only the tool's own way to say that it is off. */
function holds(doc?: PageDoc): boolean {
  if (!doc) return false;
  if ((doc.board || []).some((r) => (r?.panels || []).some((p) => p.kind !== "note"))) return true;
  if (doc.kind === "list") return !!doc.rows?.length;
  if (doc.kind === "detail") return (doc.facts?.length || 0) > 1 || !!doc.history?.length || !!doc.charts?.length;
  if (doc.kind !== "summary") return true;
  return !!(doc.headline || doc.cards?.length || doc.lists?.length || doc.meters?.length || doc.charts?.length || doc.checks?.length || doc.activity?.length || doc.bar?.length);
}

/** The parts of a page whose tool is off, each to stand in the place it names. */
export interface ToolOff {
  /** Under the title, in place of the tool's own line. */ line: string;
  /** The button that turns it on; null for someone who may not. */ button: ReactNode;
  /** In place of the page's parts; null when it is off for now and the page still shows what was read before. */ box: ReactNode;
  problem: ReactNode;
}

/** How the page of a tool that is off is drawn; null for a tool that is on. */
export function useToolOff(info: PluginInfo | undefined, doc: PageDoc | undefined): ToolOff | null {
  const me = useMe().data;
  const go = useNavigate();
  const paused = usePaused();
  const id = info?.id || "";
  const held = paused.has(id);
  const tools = useAwsTools(useAwsShown() && held, true).data;
  // AWS refused the kept key, or the tool gave no answer: its settings say what to do then.
  const change = useAwsChange((now) => { if (now.state !== "on") go(toolPage(now.tool)); });
  if (!info) return null;
  const off = !held && !!doc?.not_set_up;
  if (!off && !held && !doc?.off_for_now) return null;
  const name = info.section?.label || info.name;
  let button: ReactNode = null;
  if (off) {
    const steps = Array.isArray(info.setup_steps) ? info.setup_steps : [];
    const step = steps.find((s) => s.id === doc?.setup_step) || steps[0];
    // Only the console's owner can run a setup step.
    if (step && isTeam(me) && me?.runs_setup !== false) button = <SetupStepButton plugin={info.id} step={step.id} />;
  } else {
    const tool = tools?.find((t) => t.tool === info.id);
    if (tool) button = <Button variant="primary" disabled={!!change.busy} onClick={() => void change.ask(tool, "resume")}>{change.doing === "resume" ? W.resuming : W.resume}</Button>;
  }
  const who = off ? OFF_WORDS.whoOn : OFF_WORDS.whoAgain;
  const said = off ? OFF_WORDS.notOn(name) : OFF_WORDS.paused(name);
  return {
    line: button ? said : `${said} ${who}`, button,
    box: !off && holds(doc) ? null : (
      <div data-testid="tool-off" className="flex flex-col items-center gap-3 rounded-tile border border-dashed border-line px-4 py-8 text-center">
        <p className="font-medium">{off ? OFF_WORDS.boxOn(name) : OFF_WORDS.boxAgain(name)}</p>
        {button ? <div>{button}</div> : <p className="text-caption text-muted">{who}</p>}
      </div>
    ),
    problem: change.problem != null ? <Problem error={change.problem} /> : null,
  };
}
