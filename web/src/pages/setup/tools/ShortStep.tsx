import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import type { View, Values } from "@/pages/first-run/StepView";
import { W } from "@/pages/first-run/words";
import { Labelled, Options } from "@/pages/sign-in/parts";
import { InstallPlace } from "@/pages/setup/install/InstallCard";
import { AwsAccount, AwsSteps, type AwsStep } from "@/pages/setup/aws/AwsSteps";
import { CONFIRM, MAY, REGION } from "./modes";
import { Folded, ForTools, Title, useToolsAccount } from "./parts";
import { T } from "./words";

/** Whether a tool's step is drawn as one of the setup's short pages. */
export const isShort = (mode?: string) => mode === MAY || mode === REGION || mode === CONFIRM;

/** A tool's own turn-on step in three short pages (view.mode), with the tool's words and the same parts as S3's pages.
 *  `fields`: the step's boxes, as every other step draws them. The link to AWS is among the page's buttons (FirstRun.tsx). */
export function ShortStep({ view, values, onValues, errors, fields, steps, open }: { /** "Confirm on AWS", in place of the tool's own steps. */ steps?: readonly AwsStep[]; /** The button that opens AWS, for the tool's own steps. */ open?: ReactNode } & { view: View; values: Values; onValues: (v: Values) => void;
  errors: Record<string, string>; fields: ReactNode }) {
  const { number, name } = useToolsAccount();
  const items = view.items ?? [], at = Math.max(0, items.findIndex((i) => /\bAWS\b/.test(i.label)));
  const level = view.mode === MAY ? view.fields?.find((f) => f.kind === "choice") : undefined;
  // On the first page the first items say what each choice of the level means, in the same order.
  const each = level && items.length >= (level.options?.length ?? 0) ? level.options!.length : 0;
  const rest = view.mode === MAY ? items.slice(each).filter((i) => !i.cost) : [];
  const cost = view.mode === MAY ? items.slice(each).find((i) => i.cost) : undefined;
  return (
    <div className="flex flex-col gap-4">
      <Title title={view.heading ?? T.confirm.title} lead={view.lead} />
      {view.mode === CONFIRM && <InstallPlace />}
      {view.error && <p role="alert" className="rounded-tile bg-warn-soft px-4 py-3 text-warn">{view.error}</p>}
      {view.mode === MAY && <>
        {level ? (
          <Labelled label={level.label}>
            <Options name={`fr-${level.key}`} label={level.label} value={values[level.key] ?? level.default ?? ""} bad={!!errors[level.key]}
              describedBy={errors[level.key] ? "level-bad" : undefined} onPick={(v) => onValues({ ...values, [level.key]: v })}
              options={(level.options ?? []).map((o, n) => ({ value: o.value, title: o.label, body: (n < each && items[n].text) || o.hint || "" }))} />
            {errors[level.key] && <p id="level-bad" role="alert" className="mt-2 text-crit">{errors[level.key]}</p>}
          </Labelled>
        ) : fields && <Card className="flex flex-col gap-4">{fields}</Card>}
        {rest.length > 0 && <Card><ul className="flex flex-col">{rest.map((i) => (
          <li key={i.label} className="border-t border-line py-2.5 first:border-t-0 first:pt-0 last:pb-0"><b className="block font-semibold">{i.label}</b>{i.text}</li>))}</ul></Card>}
      </>}
      {view.mode === REGION && <Card><ForTools number={number} />{fields}</Card>}
      {view.mode === CONFIRM && <>
        <AwsSteps account={<AwsAccount number={number} name={name} />} undo={view.note}
          steps={steps ?? items.map((i, n) => ({ title: i.label.replace(/^\d+\. /, ""), line: i.text, does: n === at && open }))} />
        {fields && <Card className="flex flex-col gap-4">{fields}</Card>}
      </>}
      {(cost || view.cost) && <Labelled label={T.may.costs}><p>{cost ? <><b className="font-semibold">{cost.cost}</b>. {cost.text}</> : view.cost}</p></Labelled>}
      {view.mode !== CONFIRM && view.note && <p className="text-caption text-muted">{view.note}</p>}
      {view.details && <Folded title={W.details}><pre className="whitespace-pre-wrap font-mono text-[12.5px] [overflow-wrap:anywhere]">{view.details}</pre></Folded>}
    </div>
  );
}
