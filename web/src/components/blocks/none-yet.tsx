import { ButtonFor, Note } from "@/components/blocks/board-d";
import { BoardOf } from "@/components/blocks/slow-way";
import { Said } from "@/components/ui/said";
import { noneYet } from "@/lib/own-page";
import type { Action, PageDoc } from "@/lib/plugins";

/** A list with nothing in it yet (contract section 5, "Tabs that come and go"): what the thing is, the first button, where the tool looked, and small buttons under the card. */
export function NoneYet({ plugin, doc, onOpen, run }: { plugin: string; doc: PageDoc; onOpen: (source: string, title: string) => void; run: (a: Action) => void }) {
  const { title, line, looked, more } = doc.none!;
  return (
    <BoardOf.Provider value={plugin}>
    <div className="flex flex-col gap-3" data-testid="none-yet">
      <Note p={{ kind: "note", key: "none", card: true, title, line, button: noneYet(doc)?.button }} onOpen={onOpen} run={run}
        foot={looked && (
          <div className="mt-5 flex flex-wrap items-center justify-center gap-x-2 border-t border-line pt-3 text-caption text-muted" data-testid="looked">
            <span><Said text={looked.line} /></span><ButtonFor b={looked.button} onOpen={onOpen} run={run} link className="self-center" />
          </div>
        )} />
      {!!more?.length && <div className="flex flex-wrap justify-center gap-x-5">{more.map((b, i) => <ButtonFor key={i} b={b} onOpen={onOpen} run={run} link />)}</div>}
    </div>
    </BoardOf.Provider>
  );
}
