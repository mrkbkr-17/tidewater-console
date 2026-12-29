import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ButtonRow } from "@/components/ui/button-row";
import { Card } from "@/components/ui/card";
import { CopyBox } from "@/components/ui/copy-box";
import { Sheet } from "@/components/ui/sheet";
import { programOf } from "@/lib/tool-program";
import { useRemovable, useRemove } from "./state";
import { R } from "./words";

/** What the question says of a tool: the console's own words for it (pages/aws-connection.tsx, wordsOf). */
export interface About { name: string; full: string; stops: string; stays: string; stack?: string; }

/** The way to remove a tool from this computer, and the question before it. Nothing for anyone but an admin.
 *  connected: it has a connection to AWS, or that is not known. link: as a link on the tool's page, not as a card in its settings. */
export function RemoveTool({ plugin, about: w, connected, link, onDisconnect }: { plugin: string; about: About; connected: boolean; link?: boolean; onDisconnect?: () => void }) {
  const can = useRemovable(plugin), program = programOf({ id: plugin, name: w.full });
  const { busy, remove } = useRemove(plugin);
  const [open, setOpen] = useState(false);
  if (!can) return null;
  const parts: [string, string][] = [[R.what, R.whatText(program)], ...(connected ? [
    [R.until, w.stops.replace("can no longer", "can’t")], [R.here, R.hereText], [R.aws, [w.stack && R.stack(w.stack), w.stays].filter(Boolean).join(" ")],
    ...(onDisconnect ? [[R.too, R.tooText(w.name)]] : [])] as [string, string][] : [[R.here, R.hereOff], [R.awsOff, R.awsOffText]] as [string, string][])];
  return (
    <>
      {link ? <p><button type="button" className="touch-44 text-caption text-accent underline" onClick={() => setOpen(true)}>{R.link}</button></p> : (
        <Card>
          <h2 className="font-medium">{R.head(program)}</h2>
          <p className="mt-2">{connected ? R.text : R.textOff}</p>
          <div className="mt-3.5"><Button onClick={() => setOpen(true)}>{R.button(program)}</Button></div>
        </Card>
      )}
      <Sheet open={open} onOpenChange={setOpen} title={R.ask(program)} tone="crit" whole
        footer={(
          <ButtonRow end phone="fill">
            <Button onClick={() => setOpen(false)}>{R.cancel}</Button>
            {connected && onDisconnect && <Button disabled={busy} onClick={() => { setOpen(false); onDisconnect(); }}>{R.first(w.name)}</Button>}
            {can.id && <Button variant="danger" disabled={busy} onClick={() => remove({ id: can.id, full: w.full, kept: connected })}>{R.button(program)}</Button>}
          </ButtonRow>
        )}>
        <div className="divide-y divide-line">
          {parts.map(([head, words]) => <div key={head} className="py-3 first:pt-0 last:pb-0"><p className="mb-0.5 font-semibold">{head}</p><p>{words}</p></div>)}
          {!can.id && <div className="py-3 last:pb-0"><p className="mb-0.5 font-semibold">{R.hand}</p>
            <p className="mb-2">{can.here ? R.handText : `${R.handWhy} ${R.handText}`}</p><CopyBox text={R.command(can.package)} wrap /></div>}
        </div>
      </Sheet>
    </>
  );
}
