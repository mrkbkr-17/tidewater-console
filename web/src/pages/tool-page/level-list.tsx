import type { Level, Named } from "@/lib/tool-page";
import { Rows } from "@/pages/first-run/connect-parts";
import { Fold } from "./parts";
import { T } from "./words";

// What a tool may do at a level, as a list (docs/console-plugins.md, "levels"). The words are the tool's. An older tool sends no list: then its
// one sentence is there, as before.

/** Inside a radio button's label, so spans only. */
export function LevelText({ level }: { level: Pick<Level, "text" | "lead" | "list" | "end"> }) {
  if (!level.list?.length) return <>{level.text}</>;
  return <>
    <span className="block">{level.lead || level.text}</span>
    <span role="list" className="mt-1.5 flex flex-col gap-1">{level.list.map((x) =>
      <span key={x.name} role="listitem" className="block"><b className="font-medium text-fg">{x.name}.</b>{x.text && " " + x.text}</span>)}</span>
    {level.end && <span className="mt-1.5 block">{level.end}</span>}
  </>;
}

/** The level picked and the ones it has everything of: a tool with lists sends its levels from the least to the most. */
export const upTo = <L extends { value: string }>(levels: L[], value?: string | null) => levels.slice(0, levels.findIndex((l) => l.value === value) + 1);

/** What Tidewater never does with the tool, whatever its level. */
export const NeverRows = ({ never }: { never: Named[] }) => <Rows label={T.level.never} rows={never.map((x) => ({ ok: false, title: x.name + ".", text: x.text }))} />;

/** What AWS's own permissions would allow beyond that, folded. */
export const AwsAllows = ({ aws }: { aws: string[] }) =>
  <Fold title={T.level.aws}><div className="mt-2 flex flex-col gap-2 text-muted">{aws.map((x) => <p key={x}>{x}</p>)}</div></Fold>;
