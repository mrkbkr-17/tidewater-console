import * as Dialog from "@radix-ui/react-dialog";
import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { PickCards } from "@/components/blocks/pick-cards";
import type { usePluginActions } from "@/components/blocks/plugin-kit";
import { Button } from "@/components/ui/button";
import { ButtonRow } from "@/components/ui/button-row";
import { Sheet } from "@/components/ui/sheet";
import { StatusPill } from "@/components/ui/status-pill";
import { settingsPath, type PluginInfo } from "@/lib/plugins";
import { fillState, weekWay, type WeekButton, type WeekCard, type WeekNote } from "@/lib/busy-hours";
import { SaidBox } from "@/components/blocks/said-box";
import { TintedFacts } from "@/pages/slow/parts";

// The parts of a usual week and of its list, for any tool that answers GET /v1/week.

/** The console's own few words here; all others are the tool's. */
export const W = { hours: "Hour by hour", week: "Busy and empty hours", close: "Close", suggested: "Suggested", looking: "Looking…" } as const;

/** What the buttons go by. own: the address of the page they are on, which such a button reads again. */
export interface Ways { info: PluginInfo; tab: string; keep: URLSearchParams; own: string; again: () => void; looking: boolean; show: (c: WeekCard) => void }

/** A button of the tool, or nothing when it leads nowhere this console knows. of: what it is about, for a list with the same button on each row. */
export function press(b: WeekButton, w: Ways, of?: string): ReactNode {
  const look = { variant: b.primary ? "primary" as const : "default" as const, "aria-label": of ? `${b.label}: ${of}` : undefined };
  if (b.card) return <Button key={b.label} {...look} onClick={() => w.show(b.card!)}>{b.label}</Button>;
  if (b.opens === w.own) return <Button key={b.label} {...look} disabled={w.looking} onClick={w.again}>{w.looking ? W.looking : b.label}</Button>;
  const to = b.opens && weekWay(b.opens, w.info, w.tab, w.keep);
  return to ? <Button key={b.label} {...look} asChild><Link to={to}>{b.label}</Link></Button> : null;
}

/** A note of the tool with the buttons this console can follow. */
export const Note = ({ note, ways }: { note: WeekNote; ways: Ways }) => {
  const all = note.buttons.map((b) => press(b, ways)).filter(Boolean);
  return <SaidBox note={note} tone={note.tone}>{all.length > 0 && <div className="flex flex-wrap items-center gap-2">{all}</div>}</SaidBox>;
};

/** A card of the tool: one hour, when to run a load, or which pause times. A pick opens a form of the tool, or its settings with the values filled in: nothing is changed here. */
export function CardSheet({ card: c, ways, actions, close }: { card: WeekCard; ways: Ways; actions?: ReturnType<typeof usePluginActions>; close: () => void }) {
  const can = c.choices.filter((x) => !x.disabled);
  const [pick, setPick] = useState((can.find((x) => x.suggested) ?? can[0])?.value ?? "");
  const navigate = useNavigate();
  const on = () => {
    const x = can.find((o) => o.value === pick);
    if (!x) return;
    if (x.fill) return navigate(settingsPath(ways.info.id), { state: fillState(x.fill) });
    close();
    actions?.run({ key: "week", label: c.title, form: x.form });
  };
  const leads = c.buttons.filter((b) => b.opens).map((b) => ({ b, to: weekWay(b.opens, ways.info, ways.tab, ways.keep) })).filter((x) => x.to);
  const shuts = c.buttons.filter((b) => !b.opens && !(c.choices.length && b.primary)), goes = c.choices.length > 0 && c.buttons.find((b) => !b.opens && b.primary);
  return (
    <Sheet open whole title={c.title} onOpenChange={(o) => { if (!o) close(); }}
      footer={(
        <ButtonRow end>
          {leads.map(({ b, to }, i) => <Button key={b.label} asChild className={i === leads.length - 1 ? "me-auto" : undefined}><Link to={to} onClick={close}>{b.label}</Link></Button>)}
          {(shuts.length ? shuts.map((b) => b.label) : [W.close]).map((label) => <Dialog.Close key={label} asChild><Button variant={goes ? "default" : "primary"}>{label}</Button></Dialog.Close>)}
          {goes && <Button variant="primary" disabled={!pick} onClick={on}>{goes.label}</Button>}
        </ButtonRow>
      )}>
      <div className="flex flex-col gap-3 [overflow-wrap:anywhere]">
        {c.line && <p className="text-muted">{c.line}</p>}
        {c.pill && <p><StatusPill tone={c.pill.tone}>{c.pill.text}</StatusPill></p>}
        {c.choices.length > 0 && <PickCards f={{ key: "week-pick", label: c.title, kind: "choice", choices: c.choices.map(({ value, label, line, suggested, disabled }) => ({ value, label, line, suggested, disabled })) }} value={pick} set={setPick} inner={() => null} />}
        {c.rows.length > 0 && (
          <table className="w-full text-[13px]" aria-label={c.title}>
            <thead><tr>{c.heads.map((h, i) => <th key={i} scope="col" className="pb-1.5 pe-3 text-start font-medium text-muted">{h}</th>)}</tr></thead>
            <tbody>{c.rows.map((r, n) => <tr key={n}>{r.map((v, i) => (i ? <td key={i} className="py-0.5 pe-3 font-mono">{v}</td> : <th key={i} scope="row" className="py-0.5 pe-3 text-start font-normal">{v}</th>))}</tr>)}</tbody>
          </table>
        )}
        {c.facts.length > 0 && (
          <TintedFacts rows={c.facts} mono />
        )}
        {c.parts.map((p) => (
          <section key={p.title} aria-label={p.title} className="rounded-tile border border-line px-3.5 py-3">
            <h3 className="text-[13px] font-semibold text-muted">{p.title}</h3>
            {p.lines.length > 1 ? <ul className="mt-1 list-disc ps-5">{p.lines.map((l) => <li key={l}>{l}</li>)}</ul> : <p className="mt-1">{p.lines[0]}</p>}
          </section>
        ))}
        {c.foot && <p className="text-[13px] text-muted">{c.foot}</p>}
      </div>
    </Sheet>
  );
}
