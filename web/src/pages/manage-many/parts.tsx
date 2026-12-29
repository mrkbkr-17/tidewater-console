import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { PageHead } from "@/components/blocks/page-head";
import { Progress } from "@/components/ui/progress";
import type { LeftGroup, LeftOut, PageOf } from "@/lib/manage-many";
import type { Asked } from "@/lib/why-slow";
import { Pager } from "@/pages/slow/list-parts";
import { M } from "./words";

/** The parts the pages to manage many share. */
export const Page = ({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) => (
  <div className="flex max-w-[920px] flex-col gap-4"><PageHead title={title} pills={false} sub={sub} />{children}</div>
);
/** A card's heading. */
export const Head = ({ children }: { children: ReactNode }) => <h2 className="font-semibold [overflow-wrap:anywhere]">{children}</h2>;
/** A small grey line. */
export const Quiet = ({ children }: { children: ReactNode }) => <p className="text-[13px] text-muted">{children}</p>;
/** A row of buttons. */
export const Buttons = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap items-center gap-2">{children}</div>;

/** A name on the left, what is said about it on the right; under each other on a phone. */
export const Pair = ({ left, children }: { left: ReactNode; children: ReactNode }) => (
  <li className="grid gap-x-4 gap-y-1 border-t border-line py-3 first:border-t-0 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
    <div className="min-w-0 font-medium [overflow-wrap:anywhere]">{left}</div><div className="min-w-0 [overflow-wrap:anywhere]">{children}</div>
  </li>
);

/** The first buckets of a group, and how many more there are. */
const Names = ({ g }: { g: LeftGroup }) => <>{g.buckets.map((name) => <span key={name} className="block">{name}</span>)}{g.count > g.buckets.length && <span className="block font-normal text-muted">{M.more(g.count - g.buckets.length)}</span>}</>;

/** What is left out and why, on Check. `children`: what can be pressed there. */
export const LeftCard = ({ left, title, line, children }: { left: LeftOut; title: string; line: string; children?: ReactNode }) => (
  <Card className="flex flex-col gap-2">
    <Head>{title}</Head><Quiet>{line}</Quiet>
    <ul>{left.groups.map((g) => <Pair key={g.reason + g.why} left={<Names g={g} />}><span className="text-muted">{g.why}</span></Pair>)}</ul>
    {children}
  </Card>
);

/** Previous and Next, for a list of more than one page. */
export const Pages = ({ p, waits, go }: { p: PageOf<unknown>; waits: boolean; go: (to: Partial<Asked>) => void }) => (p.total > 0 ? (
  <Pager waits={waits} go={go} p={{ page: p.page, previous: p.page > 1, next: p.page < p.pages, previousLabel: M.previous, nextLabel: M.next, line: M.range(p.from, p.to, p.total) }} />
) : null);

/** How far it is, in words and as a bar. */
export const HowFar = ({ label, done, of }: { label: string; done: number; of: number }) => (
  <Card className="flex flex-col gap-3"><p role="status">{M.of(done, of)}</p><Progress label={label} done={done} of={of} /></Card>
);
