import { inputClass } from "@/components/blocks/form-kit";
import { cn } from "@/lib/utils";
import { inFours, isAccount } from "@/pages/sign-in/state";

/** The twelve digits, however they were typed, or "" for anything else. */
export const twelve = (typed: string) => { const n = typed.replace(/[\s-]/g, ""); return isAccount(n) ? n : ""; };

/** The box an AWS account's number is typed in, wherever it is asked for. The digits are put in fours, but only while they are typed at the end:
 *  anywhere else the cursor would jump. The label, the help and what is wrong stand around it (`described`: their ids), as each page has them. */
export const AccountInput = ({ id, value, set, wrong, described, placeholder, autoFocus, className }: { id: string; value: string; set: (v: string) => void; wrong: boolean; described: string;
  placeholder?: string; autoFocus?: boolean; className?: string }) => (
  <input id={id} autoFocus={autoFocus} type="text" inputMode="numeric" autoComplete="off" spellCheck={false} dir="ltr" placeholder={placeholder} value={value} aria-invalid={wrong || undefined}
    aria-describedby={described} className={cn(inputClass(wrong), "font-mono", className)}
    onChange={(e) => { const typed = e.target.value; set(e.target.selectionStart === typed.length ? inFours(typed) : typed); }} />
);
