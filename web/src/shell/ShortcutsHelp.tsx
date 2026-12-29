import { Fragment } from "react";
import { SubHead } from "@/components/ui/heading";
import { Sheet } from "@/components/ui/sheet";
import { held, SHORTCUTS } from "@/lib/shortcuts";

/** Every keyboard shortcut, with this computer's own keys (? opens it, and so does the search box's foot). */
export function ShortcutsHelp({ open, setOpen }: { open: boolean; setOpen: (o: boolean) => void }) {
  return (
    <Sheet open={open} onOpenChange={setOpen} title="Keyboard shortcuts">
      <div className="flex flex-col gap-5">
        {SHORTCUTS.map((g) => (
          <section key={g.where} className="flex flex-col gap-1">
            <SubHead className="card-label">{g.where}</SubHead>
            <dl>
              {g.lines.map((l) => (
                <div key={l.what} className="flex items-center justify-between gap-4 border-b border-line py-2 last:border-b-0">
                  <dt className="min-w-0">{l.what}</dt>
                  <dd className="shrink-0 text-caption text-muted">
                    {l.keys.map((k, i) => (
                      <Fragment key={k.join()}>
                        {i > 0 && " or "}
                        <kbd className="whitespace-nowrap rounded-[4px] border border-line bg-panel-2 px-1.5 py-0.5 text-[12px] text-fg">
                          {k.map((x) => (x === "Mod" ? held() : x)).join(" ")}
                        </kbd>
                      </Fragment>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        <p className="text-caption text-muted">While you type in a box, the keys for search and for this list wait until you leave it.</p>
      </div>
    </Sheet>
  );
}
