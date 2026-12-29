import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { ChoiceCard, type Choice } from "@/components/blocks/choice-card";
import { unsure } from "@/lib/lost";
import type { ToolCard } from "@/lib/setup-screens";
import { toolPath } from "@/lib/tool-page";
import { AWS_TOOLS_KEY, awsChangeProblem, putAwsTool, sendAwsChange, useAwsShown, useAwsTools, W, wordsOf, type Did } from "@/pages/aws-connection";

// A tool's AWS connection on the screens it sends itself: the calls to turn it off, connect it again or disconnect it, and the card about its account.

/** Said in the sample, where a button changes nothing. */
export const EXAMPLE = "This is an example, so nothing was changed.";

/** Turn a tool off for now, connect it again or disconnect it, with the calls Settings > AWS connection has. Throws the reason it did not
 *  happen, for the card that asked to say: that is why it is not useAwsChange (pages/aws-connection.tsx). */
export function useTurn(tool: string) {
  const qc = useQueryClient();
  const shown = useAwsShown();
  const found = (useAwsTools(shown).data ?? []).find((t) => t.tool === tool);
  const turn = async (did: Did) => {
    if (!found) throw new Error("This tool’s connection cannot be changed here.");
    const n = wordsOf(found).name;
    const after = () => { for (const key of [["first-run"], ["plugins"], ["tool-states"]]) void qc.invalidateQueries({ queryKey: key }); };
    try {
      const now = putAwsTool(qc, await sendAwsChange(tool, did), did);
      after();
      if (now && (now.trouble || now.state === "failed")) throw new Error(now.error || (did === "pause" ? W.notPausedText(n) : did === "resume" ? W.notResumedText(n) : W.why(n)));
      if (now?.state === "gone") throw new Error(`${W.notAgain(n)} ${W.notAgainText(now.stack?.stack ?? "")}`);
    } catch (e) {
      if (!unsure(e)) throw e;
      after();
      void qc.invalidateQueries({ queryKey: AWS_TOOLS_KEY });
      throw awsChangeProblem(e, found, did);
    }
  };
  return { found, turn };
}

/** The tool's own card about its AWS account: its words, and Disconnect as it is there today. */
export function AccountCard({ tool, card, example, onClose }: { tool: string; card: ToolCard; example: boolean; onClose: () => void }) {
  const { turn } = useTurn(tool);
  const go = useNavigate();
  const choices: Choice[] = card.choices.map((c) => ({ ...c, button: c.button || c.label, done: c.call ? c.done : EXAMPLE, after: c.call ? c.after : "",
    run: async () => {
      if (c.call?.path.endsWith("/disconnect")) await turn("disconnect");
      else if (c.call || !example) throw new Error("This console does not know this change. A newer one may.");
    },
    then: () => { if (c.call && c.then === "setup") go(toolPath(tool)); } }));
  return <ChoiceCard title={card.title} intro={card.intro} choices={choices} picked={card.picked} onClose={onClose} />;
}
