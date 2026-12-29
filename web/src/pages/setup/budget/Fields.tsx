import { Field, inputClass } from "@/components/blocks/form-kit";
import { cn } from "@/lib/utils";
import { amountOf, isEmail } from "./state";
import { B } from "./words";

// The two boxes of a budget, the amount and the addresses: in Settings, Budget, and with Ledger's choices (setup/choices/ToolLevels.tsx).

/** What is wrong with the budget's two boxes; "": nothing. */
export type Wrong = { amount: string; emails: string };
/** What is wrong with an amount and the addresses, said before anything is sent; null: nothing. */
export function wrongIn(amount: string, emails: string[]): Wrong | null {
  const odd = emails.find((e) => !isEmail(e));
  const no = { amount: amountOf(amount) > 0 ? "" : B.amount.wrong, emails: !emails.length ? B.who.none : odd ? B.who.wrong(odd) : emails.length > 10 ? B.who.tooMany(emails.length) : "" };
  return no.amount || no.emails ? no : null;
}

/** One of the two boxes, with its words. label: another question than the usual one, which then has no line under it. */
export function BudgetField({ of, id, value, set, busy, error, label }: { of: "amount" | "emails"; id: string; value: string; set: (v: string) => void; busy?: boolean; error?: string; label?: string }) {
  const [ask, about] = B.fields[of], help = label ? undefined : about;
  return (
    <Field label={label ?? ask} id={id} help={help} wholeHelp error={error || undefined}>
      <input id={id} type="text" inputMode={of === "amount" ? "decimal" : "email"} autoComplete="off" autoCapitalize="none" spellCheck={false} dir="ltr" value={value} disabled={busy} aria-invalid={!!error || undefined}
        aria-describedby={error ? `${id}-err` : help && `${id}-help`} className={cn(inputClass(!!error), of === "amount" ? "max-w-[150px]" : "max-w-[420px]")} onChange={(e) => set(e.target.value)} />
    </Field>
  );
}
