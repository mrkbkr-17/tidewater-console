import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Problem } from "@/components/blocks/page-head";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AwsAccount, AwsSteps, openSteps, removeSteps } from "@/pages/setup/aws/AwsSteps";
import { StepButton } from "@/pages/setup/aws/turn";
import { stackIn, useAwsWay } from "@/pages/setup/aws/way";
import { Acts } from "@/pages/sign-in/parts";
import { usePress } from "@/pages/sign-in/state";
import { BudgetCard } from "./BudgetCard";
import { useChangeSteps, useConfirmSteps } from "./ConfirmSteps";
import { BudgetField, wrongIn, type Wrong } from "./Fields";
import { act, amountOf, emailsOf, PAGES, type Budget } from "./state";
import { B } from "./words";

// The console's own budget in Settings, Budget: the form while there is none, and what is known of it once it is on. The console can't see it in
// AWS, so what is changed or deleted there is said here by the person.

/** No budget yet: the amount and the addresses, as they were typed last. */
export function SetUp({ d }: { d: Budget }) {
  const go = useNavigate(), qc = useQueryClient(), { busy, problem, press } = usePress();
  const [amount, setAmount] = useState(d.amount), [emails, setEmails] = useState(d.emails.join(", ")), [wrong, setWrong] = useState<Wrong | null>(null);
  const refuse = (no: Wrong) => { setWrong(no); document.getElementById(no.amount ? "budget-amount" : "budget-emails")?.focus(); };
  const next = () => {
    const list = emailsOf(emails), no = wrongIn(amount, list);
    if (no) { refuse(no); return; }
    setWrong(null);
    void press(async () => {
      const said = (await act(qc, "save", { amount, emails: list })).field_errors;
      if (said) refuse({ amount: said.amount ?? "", emails: said.emails ?? "" }); else go(PAGES + "/aws");
    });
  };
  return (
    <Card><form noValidate className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); next(); }}>
      <h2 className="font-semibold">{B.settings.setUp}</h2>
      <BudgetField of="amount" id="budget-amount" value={amount} set={setAmount} busy={busy} error={wrong?.amount} />
      <BudgetField of="emails" id="budget-emails" value={emails} set={setEmails} busy={busy} error={wrong?.emails} />
      <p className="text-caption text-muted">{B.form.points}</p>
      {problem != null && <Problem error={problem} />}
      <Acts><Button type="submit" variant="primary" disabled={busy}>{B.form.next}</Button></Acts>
    </form></Card>
  );
}

const SHOWN = ["change", "mail", "off"] as const;
/** The budget is on: what was chosen, and three buttons that open the steps under them, one at a time. */
export function On({ d }: { d: Budget }) {
  const [shown, setShown] = useState<(typeof SHOWN)[number] | null>(null), M = B.manage;
  return (
    <>
      <BudgetCard b={{ amount: amountOf(d.amount), points: d.points, emails: d.emails }} acts={<Acts>{SHOWN.map((k) => (
        <Button key={k} aria-expanded={shown === k} onClick={() => setShown(shown === k ? null : k)}>{M[k]}</Button>))}</Acts>} />
      {shown === "change" ? <Change d={d} done={() => setShown(null)} /> : shown === "mail" ? <Mail d={d} /> : shown === "off" && <Off d={d} />}
    </>
  );
}

const account = (d: Budget) => <AwsAccount number={d.account} name={d.account_name} />;

function Change({ d, done }: { d: Budget; done: () => void }) {
  const qc = useQueryClient(), { busy, problem, press } = usePress(), M = B.manage;
  const [amount, setAmount] = useState(d.amount), [wrong, setWrong] = useState("");
  const keep = () => {
    if (!amountOf(amount)) { setWrong(B.amount.wrong); return; }
    setWrong("");
    void press(async () => { const said = (await act(qc, "amount", { amount })).field_errors?.amount; if (said) setWrong(said); else done(); });
  };
  const steps = useChangeSteps(d.account, { title: M.same[0], line: M.same[1], does: <div className="flex flex-col items-start gap-2.5">
    <BudgetField of="amount" id="budget-new-amount" label={M.newAmount} value={amount} set={setAmount} busy={busy} error={wrong} /><StepButton disabled={busy} onClick={keep}>{M.save}</StepButton></div> });
  return <><AwsSteps label={M.todo(M.change)} account={account(d)} steps={steps} />{problem != null && <Problem error={problem} />}</>;
}

const Mail = ({ d }: { d: Budget }) => <AwsSteps label={B.manage.todo(B.manage.mail)} account={account(d)} steps={useConfirmSteps(d.emails, d.account)} />;

function Off({ d }: { d: Budget }) {
  const qc = useQueryClient(), { busy, problem, press } = usePress(), M = B.manage;
  const region = stackIn(d.upload)?.region ?? "us-east-1", at = { region, stack: d.stack };
  const way = useAwsWay({ page: "stacks", ...at, account: d.account, plain: `https://${region}.console.aws.amazon.com/cloudformation/home?region=${region}#/stacks?filteringText=${d.stack}` });
  const gone = () => void press(async () => { await act(qc, "gone"); });
  return <><AwsSteps label={M.todo(M.off)} account={account(d)} steps={[...openSteps(way, { page: "stacks", account: d.account }), ...removeSteps(d.stack),
    { title: M.steps.back, does: <StepButton disabled={busy} onClick={gone}>{M.gone}</StepButton> }]} />{problem != null && <Problem error={problem} />}</>;
}
