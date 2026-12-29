import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { FoldedText } from "@/components/ui/folded";
import { Said } from "@/components/ui/said";
import type { Many, ManyDone, Named } from "@/lib/several-form";
import { cn } from "@/lib/utils";

// Who is in a plan for several and who is left out, and how it went (lib/several-form.ts).

/** Up to this many names are in view at once; more wait behind "Show the names". */
const OPEN_UP_TO = 5;

const Names = ({ names, why }: { names: Named[]; why?: boolean }) => (
  // Reached by Tab, as it may scroll.
  <ul tabIndex={0} className="mt-1.5 max-h-52 divide-y divide-line overflow-y-auto rounded-control bg-panel-2 px-3 text-[13px]" aria-label="Names">
    {names.map((n, i) => (
      <li key={n.id || i} className="flex flex-wrap justify-between gap-x-3 py-1.5">
        <span className="min-w-0 [overflow-wrap:anywhere]">{n.name}{why && n.why && <span className="block text-crit">{n.why[0].toUpperCase() + n.why.slice(1)}</span>}</span>
        {n.where && <span className="font-mono text-[12px] text-muted">{n.where}</span>}
      </li>
    ))}
  </ul>
);

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-tile border border-line px-3.5 py-2.5" aria-label={title}>
      <h3 className="mb-1 text-[13px] font-semibold text-muted">{title}</h3>
      {children}
    </section>
  );
}

const NamesUnder = ({ names, open, children }: { names: Named[]; open?: boolean; children: ReactNode }) => (
  <div className="py-0.5"><FoldedText title={children} summary="[overflow-wrap:anywhere]" open={open}><Names names={names} /></FoldedText></div>
);

/** Both lists of a plan. The reasons are said once each, with how many they hold for. */
export function ManyLists({ many }: { many: Many }) {
  return (
    <>
      {many.go.length > 0 && <Group title={many.goTitle}><NamesUnder names={many.go} open={many.go.length <= OPEN_UP_TO}>Show the names</NamesUnder></Group>}
      {many.left.length > 0 && (
        <Group title={many.leftTitle}>
          {many.why.map((w) => <NamesUnder key={w.why} names={w.names}><b className="font-semibold">{w.names.length.toLocaleString("en-US")}</b> {w.why}</NamesUnder>)}
        </Group>
      )}
    </>
  );
}

const Box = ({ tone, title, children }: { tone: "ok" | "warn" | "crit" | "idle"; title: string; children?: ReactNode }) => (
  <div role={tone === "crit" ? "alert" : "status"} data-tone={tone} className={cn("rounded-tile px-4 py-3 [overflow-wrap:anywhere]", { ok: "bg-ok-soft", warn: "bg-warn-soft", crit: "bg-crit-soft", idle: "bg-panel-2" }[tone])}>
    <p className="font-semibold">{title}</p>
    {children}
  </div>
);

/** Above a plan that cannot be carried out: why, in the tool's words, and the page that says what it needs. */
export const ManyOff = ({ off, open }: { off: NonNullable<Many["off"]>; open: (source: string, title: string) => void }) => (
  <Box tone="crit" title={off.title}>
    {off.line && <p className="mt-0.5"><Said text={off.line} /></p>}
    {off.open && <Button className="mt-2.5" onClick={() => open(off.open!, off.title)}>See the permission</Button>}
  </Box>
);

/** Nobody left to change: the tool's words, and why for each. */
export function ManyNone({ lines, many }: { lines: string[]; many: Many }) {
  const [first = "None of these would change.", ...rest] = lines;
  return <div className="flex flex-col gap-2.5"><Box tone="idle" title={first}>{rest.map((l) => <p key={l} className="mt-0.5">{l}</p>)}</Box><ManyLists many={many} /></div>;
}

/** The tool's own sentence, its first words in bold, then who was done and who was not. */
export function ManyResult({ done, message, ok }: { done: ManyDone; message: string; ok: boolean }) {
  const cut = message.indexOf(". "), first = cut < 0 ? message : message.slice(0, cut + 1), rest = cut < 0 ? "" : message.slice(cut + 2);
  return (
    <div className="flex flex-col gap-2.5">
      <Box tone={ok ? "ok" : "warn"} title={first}>{rest && <p className="mt-0.5"><Said text={rest} /></p>}</Box>
      {done.not.length > 0 && <Group title={`${done.not.length} not done`}><Names names={done.not} why /></Group>}
      {done.go.length > 0 && <Group title={done.goTitle}><NamesUnder names={done.go} open={done.go.length <= OPEN_UP_TO}>Show the names</NamesUnder></Group>}
    </div>
  );
}
