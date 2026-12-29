import type { ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useQueryClient } from "@tanstack/react-query";
import { Problem } from "@/components/blocks/page-head";
import { Button } from "@/components/ui/button";
import { ButtonRow } from "@/components/ui/button-row";
import { Card } from "@/components/ui/card";
import { ChoiceBoxes } from "@/components/ui/choice-boxes";
import { Sheet } from "@/components/ui/sheet";
import { postJson } from "@/lib/api";
import { cn } from "@/lib/utils";
import { CHOICE, usePress, type SignInChoice } from "./state";
import { P } from "./words";

/** The parts the sign-in pages are made of. */

/** A card with a small title. */
export function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return <Card><h2 className="mb-3 text-[17px] font-semibold">{label}</h2>{children}</Card>;
}

/** Radio buttons with a line or more under each, one card a choice. */
export function Options<T extends string>({ name, label, value, onPick, options, bad, describedBy }: {
  name: string; label: string; value: T | ""; onPick: (v: T) => void; options: { value: T; title: string; body: ReactNode }[]; bad?: boolean; describedBy?: string;
}) {
  return <ChoiceBoxes look="tile" name={name} label={label} picked={value === "" ? [] : [value]} onPick={onPick} wrong={bad} describedBy={describedBy}
    options={options.map((o) => ({ value: o.value, title: o.title, text: o.body }))} />;
}

/** The buttons under a page. On a phone, of three the first has a row of its own, so "Back" always stands beside another one. */
export const Acts = ({ children }: { children: ReactNode }) => <ButtonRow phone="pair">{children}</ButtonRow>;

/** A coloured box: something went well, or needs a look. alert: a screen reader says it at once. All its words are in the colour; in the amber box
 *  (ui/amber-box.tsx) only the title is, so the two stay apart. */
export const Said = ({ tone, title, children, alert }: { tone: "ok" | "warn"; title: ReactNode; children: ReactNode; alert?: boolean }) => (
  <div role={alert ? "alert" : undefined} className={cn("rounded-tile px-4 py-3", tone === "ok" ? "bg-ok-soft text-ok" : "bg-warn-soft text-warn")}>
    <b className="block font-semibold">{title}</b>{children}</div>
);

/** Asked before AWS sign-in is switched off. It ends everyone's sign-in but the owner's, so an admin who came in with AWS is told that. */
export function BackToPassword({ open, onOpenChange, owner, done }: { open: boolean; onOpenChange: (o: boolean) => void; owner: boolean; done: (c: SignInChoice) => void }) {
  const A = P.settings.ask;
  const qc = useQueryClient();
  const { busy, problem, press } = usePress();
  const off = () => press(async () => {
    const now = await postJson<SignInChoice>(CHOICE, { choice: "password" });
    if (!owner) { window.location.assign("/signin/local"); return; }
    qc.setQueryData(["signin-choice"], now);
    onOpenChange(false);
    done(now);
  });
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={A.title} footer={(
      <ButtonRow end>
        <Dialog.Close asChild><Button>{A.keep}</Button></Dialog.Close>
        <Button variant="danger" disabled={busy} onClick={() => void off()}>{A.yes}</Button>
      </ButtonRow>)}>
      <div className="flex flex-col gap-3.5"><p>{owner ? A.lines[0] : P.beyond.notOwner}</p><p>{A.lines[1]}</p>
        {problem != null && <Problem error={problem} />}</div>
    </Sheet>
  );
}
