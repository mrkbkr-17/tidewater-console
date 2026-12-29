import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { Field, inputClass } from "@/components/blocks/form-kit";
import { AccountNumber } from "@/components/ui/account-number";
import { cn } from "@/lib/utils";
import { OFF_AT_FIRST, REGIONS } from "@/pages/first-run/connect-words";
import { signInAddress } from "@/pages/sign-in/state";
import { AccountInput } from "./account-input";
import { ADDRESS, N } from "./account-words";

/** The three things that are asked once: an account's number, the region, and the address of the AWS sign-in page. */

/** The box for an account's number in the first setup. What is wrong takes the place of the help; on a tool's own pages both stand there (tools/account.tsx). */
export const NumberField = ({ id, label, value, onChange, help, wrong }: { id: string; label: string; value: string; onChange: (v: string) => void; help: string; wrong?: string }) => (
  <Field label={label} id={id} help={help} wholeHelp error={wrong || undefined}>
    <AccountInput id={id} value={value} set={onChange} wrong={!!wrong} described={wrong ? id + "-err" : id + "-help"} placeholder="0000 0000 0000" className="max-w-[420px]" />
  </Field>
);

/** Every AWS region by the part of the world it is in, in AWS's own order of names. */
const WORLD: readonly (readonly [string, RegExp])[] = [["North America", /^(us|ca|mx)-/], ["South America", /^sa-/], ["Europe", /^eu-/], ["Middle East", /^(me|il)-/], ["Africa", /^af-/], ["Asia Pacific", /^ap-/]];
/** value "": none is chosen yet. fixed: it is known, so it can't be changed. */
export function RegionField({ value, onChange, label = N.region.label, help, wrong, fixed }: { value: string; onChange: (r: string) => void; label?: string; help?: string; wrong?: string; fixed?: boolean }) {
  return (
    <Field label={label} id="acc-region" help={help} wholeHelp error={wrong || undefined}>
      <div className="relative max-w-[420px]"><select id="acc-region" value={value} disabled={fixed} onChange={(e) => onChange(e.target.value)} aria-invalid={!!wrong || undefined}
        aria-describedby={wrong ? "acc-region-err" : help ? "acc-region-help" : undefined} className={cn(inputClass(!!wrong), "appearance-none pe-9")}>
        {!REGIONS[value] && <option value={value}>{value || "Pick a region"}</option>}{WORLD.map(([part, own]) => (
        <optgroup key={part} label={part}>{Object.keys(REGIONS).filter((r) => own.test(r)).map((r) => <option key={r} value={r}>{REGIONS[r]}, {r}{OFF_AT_FIRST.has(r) && ` (${N.region.off})`}</option>)}</optgroup>))}</select>
        <ChevronDown aria-hidden className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted" /></div>
    </Field>
  );
}

/** What the typed address is, in words. */
function said(typed: string): ReactNode {
  const a = signInAddress(typed);
  if (a.kind === "portal") return <><b>{ADDRESS.portal[0]}</b>{ADDRESS.portal[1]}</>;
  if (a.kind === "general") return <><b>{ADDRESS.general[0]}</b>{ADDRESS.general[1]}</>;
  if (a.kind !== "account") return null;
  return a.number ? <><b>{ADDRESS.account[0]}<AccountNumber number={a.number} />{ADDRESS.account[1]}</b>{ADDRESS.account[2]}</> : <><b>{ADDRESS.named[0](a.name!)}</b>{ADDRESS.named[1]}</>;
}
/** plain: only AWS's sign-in page is asked for, so nothing is said about what kind of address it is. */
export function AddressField({ value, onChange, label = N.address.label, help = N.address.help, placeholder = "https://", wrong, plain }: { value: string; onChange: (v: string) => void; label?: string; help?: string; placeholder?: string; wrong?: string; plain?: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <Field label={label} id="acc-address" help={help} wholeHelp error={wrong || undefined}>
        <input id="acc-address" type="text" inputMode="url" autoComplete="off" spellCheck={false} dir="ltr" placeholder={placeholder} value={value} aria-invalid={!!wrong || undefined}
          aria-describedby={wrong ? "acc-address-err" : "acc-address-help"} className={inputClass(!!wrong)} onChange={(e) => onChange(e.target.value)} />
      </Field>
      <p role="status" className="text-[13px] text-muted empty:hidden [&_b]:font-semibold [&_b]:text-fg">{!plain && said(value)}</p>
    </div>
  );
}
