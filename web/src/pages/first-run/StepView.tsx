import type { ReactNode } from "react";
import { Field, inputClass } from "@/components/blocks/form-kit";
import { AccountNames } from "@/components/ui/account-names";
import { Card } from "@/components/ui/card";
import { ChoiceBoxes } from "@/components/ui/choice-boxes";
import { FoldedText } from "@/components/ui/folded";
import { OutLink } from "@/components/ui/out-link";
import { isShort, ShortStep } from "@/pages/setup/tools/ShortStep";
import type { AwsStep } from "@/pages/setup/aws/AwsSteps";
import { W } from "./words";

// A setup step's page, drawn from the view the server sent (docs/tool-steps.md): the tool's own words in fixed parts, or one
// of the short pages (by mode). Every word of the console's own is in words.ts.

/** One thing a step asks for. */
export interface StepField {
  key: string; label: string; kind: "text" | "choice"; help?: string; default?: string; required?: boolean;
  options?: { value: string; label: string; hint?: string }[];
}
/** What the server says to draw for a step; each part is optional. */
export interface View {
  heading?: string; lead?: string; code?: string; note?: string; error?: string; continue_label?: string; cost?: string;
  details?: string; link?: { label: string; url: string }; poll?: boolean; mode?: string; help_topic?: string;
  items?: { label: string; text?: string; cost?: string; state?: string }[];
  fields?: StepField[]; values?: Record<string, string>; field_errors?: Record<string, string>;
}
/** How a step stands, what it has made so far, and its page. */
export interface Answer { status: "working" | "waiting" | "partly-done" | "done"; made: string[]; view: View }
/** What was filled in, by the field's key. */
export type Values = Record<string, string>;

const ITEM: Record<string, string> = { made: W.made, failed: W.notMade, making: W.makingNow, waiting: W.waitingItem };

/** A closed list box shows one line and cuts the rest off (about this many letters fit on a phone). A list with a longer
 *  choice is drawn as rows to pick from, whose words wrap. The console's own list of AWS regions is too long for that. */
const FITS = 36, ROWS_MAX = 20;
type Option = NonNullable<StepField["options"]>[number];
const words = (o: Option) => (o.hint ? `${o.label} (${o.hint})` : o.label);
const asRows = (f: StepField) => f.kind === "choice" && (f.options ?? []).length <= ROWS_MAX && (f.options ?? []).some((o) => words(o).length > FITS);

/** The step's fields, each with its help and what is wrong with it. */
function Fields({ fields, values, onValues, errors, wholeHelp }: { fields: StepField[]; values: Values; onValues: (v: Values) => void;
  errors: Record<string, string>; wholeHelp?: boolean }) {
  return (
    <>
      {fields.map((f) => {
        const id = `fr-${f.key}`;
        const value = values[f.key] ?? f.default ?? "";
        const set = (v: string) => onValues({ ...values, [f.key]: v });
        const bad = !!errors[f.key];
        const rows = asRows(f);
        const about = { "aria-invalid": bad || undefined, "aria-describedby": bad ? `${id}-err` : f.help ? `${id}-help` : undefined };
        return (
          <Field key={f.key} label={f.label} id={id} help={f.help} wholeHelp={wholeHelp} error={errors[f.key]} group={rows}>
            {rows ? <ChoiceBoxes look="plain" id={id} name={id} label={f.label} options={(f.options ?? []).map((o) => ({ value: o.value, title: o.label, text: o.hint }))}
              picked={[value]} onPick={set} wrong={bad && `${id}-err`} describedBy={about["aria-describedby"]} /> : f.kind === "choice" ? (
              <select id={id} {...about} className={inputClass(bad)} value={value} onChange={(e) => set(e.target.value)}>
                {!value && <option value="">{W.pickOne}</option>}
                {(f.options ?? []).map((o) => <option key={o.value} value={o.value}>{words(o)}</option>)}
              </select>
            ) : (
              <input id={id} {...about} type="text" autoComplete="off" spellCheck={false} className={inputClass(bad)} value={value}
                onChange={(e) => set(e.target.value)} />
            )}
          </Field>
        );
      })}
    </>
  );
}

/** The title and the line under it, in the size of a tool's page: the step stands beside a list of steps, where PageTitle's is too large. */
function Head({ title, lead }: { title: string; lead?: string }) {
  return <><h1 className="page-title text-title">{title}</h1>{lead && <p className="text-muted"><AccountNames>{lead}</AccountNames></p>}</>;
}

/** The page of one step. What is typed is kept by the page around it. */
export function StepView({ step, answer, values, onValues, errors, steps, open }: { /** "Confirm on AWS" (ShortStep.tsx). */ steps?: readonly AwsStep[]; open?: ReactNode; step: { title: string; description: string }; answer: Answer;
  values: Values; onValues: (v: Values) => void; errors: Record<string, string> }) {
  const v = answer.view ?? {};
  const said = { ...(v.field_errors ?? {}), ...errors };
  const fields = v.fields ?? [];
  if (isShort(v.mode)) {
    return <ShortStep steps={steps} open={open} view={v} values={values} onValues={onValues} errors={said} fields={fields.length > 0 && <Fields fields={fields} values={values} onValues={onValues} errors={said} wholeHelp />} />;
  }
  return (
    <div className="flex flex-col gap-4">
      <Head title={v.heading ?? step.title} lead={v.lead ?? step.description} />
      {v.error && <p role="alert" className="text-crit">{v.error}</p>}
      {answer.status === "partly-done" && <p>{W.partly}</p>}
      {v.code && <p className="font-mono text-[28px] tracking-widest">{v.code}</p>}
      {v.link && <OutLink className="text-accent" href={v.link.url}>{v.link.label}</OutLink>}
      {(v.items?.length || answer.made.length > 0) && (
        <Card><ul className="flex flex-col gap-2" aria-label="Changes">
          {(v.items ?? answer.made.map((m) => ({ label: m, state: "made" } as { label: string; state?: string; text?: string; cost?: string }))).map((i) => (
            <li key={i.label} className="flex flex-col">
              <span className="flex justify-between gap-2"><span className="font-medium">{i.label}</span>
                <span className="text-caption text-muted">{(i.state && ITEM[i.state]) || i.cost}</span></span>
              {i.text && <span className="text-caption text-muted">{i.text}</span>}
            </li>
          ))}
        </ul>{v.cost && <p className="mt-3 font-medium">{v.cost}</p>}</Card>
      )}
      {fields.length > 0 && (
        <Card className="flex flex-col gap-4">
          <Fields fields={fields} values={values} onValues={onValues} errors={said} wholeHelp={!!v.mode} />
        </Card>
      )}
      {v.note && <p className="text-muted">{v.note}</p>}
      {v.details && <FoldedText short title={W.details} summary="text-accent">
        <pre className="mt-2 whitespace-pre-wrap font-mono text-[12.5px]">{v.details}</pre></FoldedText>}
    </div>
  );
}
