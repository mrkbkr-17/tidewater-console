import { cn } from "@/lib/utils";

const LOOK = {
  /** On a board: the picked word is dark. */
  board: { frame: "board-switch border border-line-2 p-[3px]", button: "rounded-[6px] px-2.5 py-0.5 text-[13px]", on: "bg-fg font-semibold text-bg" },
  /** On a grey ground, over a list: the picked word is a white tile. */
  soft: { frame: "bg-panel-2 p-0.5", button: "rounded-[7px] px-2.5 py-1.5 text-[12.5px] font-medium", on: "bg-panel text-fg" },
};

/** A switch between a few words (Size, Growth, Cost), of which one is on. It redraws in place. `wrap`: it goes on to a second line where there is no room.
 *  `scroll`: it stays on one line there, and is pushed sideways. */
export function WordSwitch<K extends string>({ items, value, onChange, label, wrap = false, scroll = false, look = "board" }: {
  items: readonly { key: K; label: string }[]; value: K; onChange: (k: K) => void; label: string; wrap?: boolean; scroll?: boolean; look?: keyof typeof LOOK;
}) {
  const l = LOOK[look];
  return (
    <div className={cn(scroll ? "flex w-fit max-w-full overflow-x-auto [&>*]:shrink-0 [&>*]:whitespace-nowrap" : "inline-flex", "rounded-control", wrap && "flex-wrap", l.frame)} role="group" aria-label={label}>
      {items.map((it) => (
        <button key={it.key} type="button" aria-pressed={it.key === value} onClick={() => onChange(it.key)}
          className={cn("touch-44", l.button, it.key === value ? l.on : "text-muted hover:text-fg")}>{it.label}</button>
      ))}
    </div>
  );
}
