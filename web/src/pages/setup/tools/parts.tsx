import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { Field } from "@/components/blocks/form-kit";
import { AccountNames } from "@/components/ui/account-names";
import { AccountBox } from "@/components/ui/account-number";
import { Button } from "@/components/ui/button";
import { FoldedText } from "@/components/ui/folded";
import { PageTitle } from "@/components/ui/page-title";
import { postJson } from "@/lib/api";
import { AccountInput, twelve } from "@/pages/setup/account-input";
import { HelpPair } from "@/pages/setup/HelpPair";
import type { HelpPage } from "@/pages/setup/help-texts";
import { Acts } from "@/pages/sign-in/parts";
import { LINK } from "@/pages/sign-in/setup-parts";
import { W as S } from "@/pages/sign-in/setup-words";
import { inNew, useNewAccount } from "@/pages/sign-in/new-account";
import { ACCOUNT, inFours, isAccount, useAwsAccount, usePress } from "@/pages/sign-in/state";
import { C } from "@/pages/first-run/connect-words";
import { T } from "./words";

/** The parts of the tools' short pages in the first setup: S3's (first-run/ConnectAws.tsx) and the other tools' (ShortStep.tsx). */

/** On a page's outer element (onClickCapture): the second click of a double click presses no button. The first one may have brought the
 *  next page already, with its own button in the same place. */
export const onePress = (e: MouseEvent) => {
  if (e.detail > 1 && (e.target as Element).closest("button, a")) { e.preventDefault(); e.stopPropagation(); }
};

/** The page's title, its line and its help. A page that a press brought starts at its top, with the keyboard at its title. */
export const Title = ({ title, lead, help, beside }: { title: string; lead?: ReactNode; help?: HelpPage; /** In the place of the help. */ beside?: ReactNode }) => (
  <PageTitle title={title} lead={lead && <AccountNames>{lead}</AccountNames>} beside={beside ?? (help && <HelpPair page={help} />)} />
);

/** The keyboard and a screen reader start at a new page's title, and the window at its top. */
export function AtTitle({ children }: { children: ReactNode }) {
  const at = useRef<HTMLDivElement>(null);
  useEffect(() => { window.scrollTo?.(0, 0); at.current?.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true }); }, []);
  return <div ref={at} className="flex flex-col gap-4">{children}</div>;
}

/** More about something, folded until it is asked for. Account numbers in it are drawn as such. */
export const Folded = ({ title, children }: { title: ReactNode; children: ReactNode }) => (
  <FoldedText title={title} summary="text-accent" body="mt-3"><AccountNames>{children}</AccountNames></FoldedText>
);

/** The server has another account number now: every page that shows it has it at once, and what AWS sign-in says about it is read again. */
export function useAccountChanged() {
  const qc = useQueryClient();
  return (number: string) => {
    qc.setQueryData(["aws-account"], { number });
    void qc.invalidateQueries({ queryKey: ["identity-center"] });
  };
}

/** Keeps the account number typed in the first setup, for every page that shows it. */
export function useKeepAccount() {
  const changed = useAccountChanged();
  return async (number: string) => {
    await postJson(ACCOUNT, { number });
    changed(number);
  };
}

/** "For account 4444 5555 6666. Change it", which changes it in its place. Nothing where no number was entered. */
export function ForAccount({ number }: { number: string | null }) {
  const A = T.forAccount;
  const keep = useKeepAccount();
  const [text, setText] = useState<string | null>(null);
  const { busy, problem, setProblem, press } = usePress();
  if (!number) return null;
  if (text === null) {
    return <AccountBox className="mb-3.5" label={A.for} number={number}>
      <button type="button" className={LINK} onClick={() => setText(inFours(number))}>{A.change}</button></AccountBox>;
  }
  const close = () => { setText(null); setProblem(null); };
  const save = (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    void press(async () => {
      const digits = twelve(text);
      if (!digits) throw new Error(A.wrong);
      if (digits !== number) await keep(digits);
      close();
    });
  };
  const wrong = problem instanceof Error ? problem.message : undefined;
  return (
    <form noValidate onSubmit={save} className="mb-3.5 flex flex-col gap-3 rounded-[10px] bg-accent-soft px-[13px] py-3">
      <Field label={S.account.label} id="tools-account" help={S.account.help} wholeHelp error={wrong}>
        <AccountInput id="tools-account" autoFocus value={text} set={(v) => { setText(v); setProblem(null); }} wrong={!!wrong} described={wrong ? "tools-account-err" : "tools-account-help"} />
      </Field>
      <Acts><Button type="submit" disabled={busy}>{A.save}</Button><Button type="button" variant="ghost" disabled={busy} onClick={close}>{A.cancel}</Button></Acts>
    </form>
  );
}

/** The account the tools go in: the new one, once it is there and is the one to use, or else the number entered. name: the new one's. */
export function useToolsAccount(): { number: string | null; name: string } {
  const kept = useAwsAccount().data?.number, now = useNewAccount().data;
  return inNew(now) ? { number: now!.account, name: now!.name } : { number: isAccount(kept) ? kept : null, name: "" };
}

/** The same line on a tool's region page: the new account, which nobody changes here, or the number entered. */
export function ForTools({ number }: { number: string | null }) {
  const now = useNewAccount().data, F = C.apart.forAccount;
  return inNew(now) ? <AccountBox className="mb-3.5" label={F} number={now!.account} name={now!.name} />
    : <ForAccount number={number} />;
}
