import { useId, useState } from "react";
import { FieldInput } from "@/components/blocks/plugin-kit";
import { StatusPill } from "@/components/ui/status-pill";
import { dollars } from "@/lib/format";
import type { FieldDef, PageDoc } from "@/lib/plugins";
import { cn } from "@/lib/utils";

// A field for an amount of money the tool has a suggestion for (contract section 4, "A suggested amount"): the suggestion or
// an amount of one's own, and under it whether the warning would come at once.

/** "40", "$1,250.50" as a number; null for anything else. */
export function amount(v: unknown): number | null {
  const t = String(v ?? "").trim().replace(/^\$/, "");
  return /^\d+(\.\d{1,2})?$/.test(t) || /^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(t) ? Number(t.replace(/,/g, "")) : null;
}

/** What a warning at this amount would do today; nothing while there is no amount. */
export function wouldWarn(v: unknown, now: NonNullable<PageDoc["now"]>): string {
  const n = amount(v);
  if (n === null || n <= 0) return "";
  if (now.spent > n) return "It would warn at once: the app has spent more already.";
  if (now.likely === undefined) return "It would not warn now. It is too early to tell what is likely this month.";
  const likely = `${now.at_least ? "at least " : ""}${dollars(now.likely)} is likely this month.`;
  return `${now.likely > n ? "It would warn at once" : "It would not warn now"}: ${likely}`;
}

/** A field for an amount where the tool suggests one: the suggestion or an amount of the person's own, and what it is now. */
export function AmountField({ f, value, set, error, suggested, now }: {
  f: FieldDef; value: unknown; set: (v: string) => void; error?: string; suggested: NonNullable<PageDoc["suggested"]>; now?: PageDoc["now"];
}) {
  const name = useId();
  const same = value === suggested.value || (amount(value) !== null && amount(value) === amount(suggested.value));
  const [own, setOwn] = useState(!same);
  const mine = own || !same;
  const line = now && wouldWarn(value, now);
  const box = (on: boolean) => cn("flex cursor-pointer items-start gap-2.5 rounded-tile border px-3.5 py-2.5", on ? "border-accent bg-accent-soft" : "border-line-2");
  return (
    <div className="flex flex-col gap-2" data-testid="amount-field">
      <div role="radiogroup" aria-label={f.label} className="flex flex-col gap-2">
        <label className={box(!mine)}>
          <input type="radio" name={name} className="mt-1 accent-accent-solid" checked={!mine} onChange={() => { setOwn(false); set(suggested.value); }} />
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-2 font-medium">{suggested.label}<StatusPill tone="ok">Suggested</StatusPill></span>
            {suggested.line && <span className="block text-caption text-muted">{suggested.line}</span>}
          </span>
        </label>
        <label className={box(mine)}>
          <input type="radio" name={name} className="mt-1 accent-accent-solid" checked={mine} onChange={() => {
            setOwn(true);
            const at = document.getElementById(`pf-${f.key}`);
            if (at instanceof HTMLInputElement) { at.focus(); at.select(); }
          }} />
          <span className="font-medium">My own amount</span>
        </label>
      </div>
      <FieldInput f={{ ...f, help: undefined }} value={value} set={(v) => { setOwn(amount(v) !== amount(suggested.value)); set(String(v ?? "")); }} error={error} />
      <p className="min-h-5 text-caption text-muted" aria-live="polite" data-testid="would-warn">{line}</p>
    </div>
  );
}
