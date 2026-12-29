import { Navigate } from "react-router-dom";
import { Loading, Problem } from "@/components/blocks/page-head";
import { ReadProblem } from "@/components/blocks/tool-read";
import { toolSetupPath, useToolView } from "@/lib/tool-page";
import { follow } from "@/pages/first-run/ConnectAws";
import { W } from "@/pages/first-run/words";
import { usePress } from "@/pages/sign-in/state";
import { AwsBack, useSetupFile, type Picked } from "./AwsBack";

/** "Confirm on AWS" for a tool with a page of its own and no step in the first setup, such as Costs: the same page as EC2's. want: what was
 *  confirmed; back by AWS's link it is what the file was made for. With neither, the tool's own page asks. */
export function OwnPage({ tool, want, back, onward }: { tool: string; want?: Picked; back: () => void; onward: (account?: string) => Promise<void> }) {
  const read = useToolView(tool, true, follow.every), getFile = useSetupFile(tool, read);
  const { busy, problem, press } = usePress();
  const view = read.data, s = view?.state;
  if (!view) return read.error ? <ReadProblem error={read.error} again={read.refetch} asking={read.isFetching} /> : <Loading what={W.loading} />;
  const picked = want ?? (s?.first || view.page.on ? { level: s?.level ?? "", region: s?.region ?? "" } : null);
  if (!picked) return <Navigate to={toolSetupPath(tool)} replace />;
  return (
    <div className="flex flex-col gap-4">
      <AwsBack tool={tool} picked={picked} read={read} busy={busy} download={(of) => void press(() => getFile(of))} back={back} onward={() => onward(view.page.account)} />
      {problem != null && <Problem error={problem} />}
    </div>
  );
}
