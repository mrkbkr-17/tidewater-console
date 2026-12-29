import type { ReactNode } from "react";
import { AccountNames } from "@/components/ui/account-names";
import { cn } from "@/lib/utils";

// The one drawing of an AWS account number, and the one function that writes it in fours. Every page that
// shows the twelve digits uses these; only text to copy, a box to type in and a list's own options take inFours alone.

/** Digits in fours, as they are typed. Anything else stays as it is, for the page to refuse. */
export const inFours = (n: string) => /^[\d\s-]*$/.test(n) ? n.replace(/\D/g, "").replace(/(\d{4})(?=\d)/g, "$1 ") : n;

const SIZE = { line: "", own: "block text-[17px] leading-snug", box: "block text-[20px] leading-snug", large: "text-[22px] leading-snug" };

/** The number: bold, in the text's own color, never over two lines. One click selects it all, the gaps are
 *  drawn but not copied, and it is read digit by digit.
 *  size: "line" in a sentence; "own" on a line of its own in a list of facts; "box" the same in a green or yellow box; "large" is AccountBox's.
 *  plain: inside a link or a button, with the weight and color of that. */
export function AccountNumber({ number, size = "line", plain }: { number: string; size?: keyof typeof SIZE; plain?: boolean }) {
  const parts = inFours(number).split(" ");
  return (
    <span role="img" aria-label={`AWS account ${[...number.replace(/\D/g, "")].join(" ")}`} dir="ltr"
      onClick={plain ? undefined : (e) => { if (e.detail > 1) getSelection()?.selectAllChildren(e.currentTarget); }}   // a double or triple click would take a part of it in some browsers
      className={cn("whitespace-nowrap font-mono", !plain && "select-all font-semibold text-fg", SIZE[size])}>
      {parts.map((p, n) => <span key={n}>{n > 0 && <span className="select-none"> </span>}{p}</span>)}
    </span>
  );
}

/** Words that have account numbers in fours in them, each drawn by the part above. */
export const withNumbers = (words: string, plain?: boolean): ReactNode =>
  words.split(/(?<!\d)(\d{4} \d{4} \d{4})(?!\d)/).map((w, n) => (n % 2 ? <AccountNumber key={n} number={w} plain={plain} /> : w));

/** The account called out: a label, the number large on its own line, and one small line when it helps. words: said in the number's place.
 *  name: beside the number, only where Tidewater has one already. */
export const AccountBox = ({ label, number, name, words, children, className }: { label: string; number?: string | null; name?: string; words?: string; children?: ReactNode; className?: string }) => (
  <div className={cn("rounded-[10px] bg-accent-soft px-[13px] py-[9px] text-fg", className)}>
    <p className="text-[13px]">{label}</p>
    <p className="my-0.5 text-[22px] leading-snug">{number ? <><AccountNumber number={number} size="large" />{name && <span className="ms-3 inline-block [overflow-wrap:anywhere]">{name}</span>}</>
      : <span className="font-semibold [overflow-wrap:anywhere]">{words || name}</span>}</p>
    {children && <div className="text-[13px] text-muted"><AccountNames>{children}</AccountNames></div>}
  </div>
);
