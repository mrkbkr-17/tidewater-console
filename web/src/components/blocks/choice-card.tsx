import * as Dialog from "@radix-ui/react-dialog";
import { useState, type ReactNode } from "react";
import { Problem } from "@/components/blocks/page-head";
import { Button } from "@/components/ui/button";
import { ButtonRow } from "@/components/ui/button-row";
import { FoldedText } from "@/components/ui/folded";
import { Sheet } from "@/components/ui/sheet";
import { StatusPill } from "@/components/ui/status-pill";
import { useOnce } from "@/lib/once";
import { cn } from "@/lib/utils";

// A card for a change with more than one way to go: the person picks, reads what will and will not happen, and only then presses the button that does it.

/** One way to go in a choice card. run: what the last button does; it throws to say why not. then: where the card leads once it is closed. */
export interface Choice {
  value: string; label: string; line: string; suggested?: boolean; /** It is so already: shown, and cannot be picked. */ now?: boolean;
  will: string[]; wont: string[]; undo: string; details?: string; button: string; done: string; after?: string;
  run: () => Promise<unknown>; then?: () => void;
}

const W = { nothing: "Nothing changes until you press the button.", will: "What will happen", wont: "What will not change", undo: "To undo", details: "Technical details",
  cancel: "Cancel", on: "Continue", back: "Back", close: "Close", suggested: "Suggested", now: "This is what it may do now.", busy: "One moment…" };

/** One part of the card's second page, with its heading. */
const Block = ({ title, children }: { title: string; children: ReactNode }) =>
  <div className="rounded-tile border border-line px-4 py-3"><h3 className="card-label mb-1.5">{title}</h3>{children}</div>;
/** Short lines as a list. */
const Points = ({ of }: { of: string[] }) => <ul className="list-disc ps-5">{of.map((x) => <li key={x} className="my-0.5">{x}</li>)}</ul>;

/** A change asked in three short pages of one card: which way, what will happen, done. Nothing is sent before the last button. */
export function ChoiceCard({ title, intro, choices, picked, onClose }: { title: string; intro: string; choices: Choice[]; picked?: string; onClose: () => void }) {
  const can = choices.filter((c) => !c.now);
  const [value, setValue] = useState((can.find((c) => c.value === picked) ?? can.find((c) => c.suggested) ?? can[0])?.value ?? "");
  const [page, setPage] = useState<"ask" | "read" | "done">("ask");
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<unknown>(null);
  const once = useOnce();
  const c = choices.find((x) => x.value === value);
  const close = () => { if (busy) return; onClose(); if (page === "done") c?.then?.(); };
  const send = async () => {
    if (!c) return;
    setBusy(true); setWrong(null);
    try { await c.run(); setPage("done"); } catch (e) { setWrong(e); } finally { setBusy(false); }
  };
  const footer = (
    <ButtonRow end phone="fill">
      {page === "ask" && <><Dialog.Close asChild><Button>{W.cancel}</Button></Dialog.Close><Button variant="primary" disabled={!c} onClick={() => setPage("read")}>{W.on}</Button></>}
      {page === "read" && <><Button disabled={busy} onClick={() => { setWrong(null); setPage("ask"); }}>{W.back}</Button>
        <Button variant="primary" disabled={busy} onClick={() => once(send)}>{busy ? W.busy : c?.button}</Button></>}
      {page === "done" && <Button variant="primary" onClick={close}>{W.close}</Button>}
    </ButtonRow>
  );
  return (
    <Sheet open onOpenChange={(o) => { if (!o) close(); }} title={title} whole footer={footer}>
      {page === "ask" && (
        <div className="flex flex-col gap-3">
          <p>{intro}</p>
          <div role="radiogroup" aria-label={title} className="divide-y divide-line overflow-hidden rounded-tile border border-line">
            {choices.map((x) => (
              <label key={x.value} className={cn("flex gap-3 px-4 py-3", x.now ? "cursor-default" : "cursor-pointer", x.value === value && "bg-accent-soft")}>
                <input type="radio" name="choice" value={x.value} checked={x.value === value} disabled={x.now} onChange={() => setValue(x.value)} className="mt-1 shrink-0 accent-accent-solid" />
                <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center justify-between gap-2"><b className="font-semibold">{x.label}</b>{x.suggested && <StatusPill tone="info">{W.suggested}</StatusPill>}</span>
                  <small className="block text-[12.5px] text-muted">{x.line}{x.now && <b className="font-semibold"> {W.now}</b>}</small></span>
              </label>
            ))}
          </div>
        </div>
      )}
      {page === "read" && c && (
        <div className="flex flex-col gap-2.5">
          <p>{W.nothing}</p>
          {c.will.length > 0 && <Block title={W.will}><Points of={c.will} /></Block>}
          {c.wont.length > 0 && <Block title={W.wont}><Points of={c.wont} /></Block>}
          {c.undo && <Block title={W.undo}><p>{c.undo}</p></Block>}
          {c.details && <FoldedText summary="py-1 text-caption text-muted" title={W.details}>
            <pre className="mt-1 whitespace-pre-wrap rounded-tile bg-panel-2 p-3 font-mono text-[12.5px] [overflow-wrap:anywhere]">{c.details}</pre></FoldedText>}
          {wrong != null && <Problem error={wrong} />}
        </div>
      )}
      {page === "done" && c && <div role="status" className="rounded-tile bg-ok-soft px-4 py-3"><b className="block font-semibold">{c.done}</b>{c.after}</div>}
    </Sheet>
  );
}
