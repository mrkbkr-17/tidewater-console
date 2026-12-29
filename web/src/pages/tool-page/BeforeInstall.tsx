import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { BeforePage, Shot } from "./before";
import { T } from "./words";

// One page for every tool before it is installed: what you get, pictures, every feature with its level.
// All words about the tool come from the tool. Its colour is a value in --tool, which only the classes below use.

const B = T.before;
const PILL = "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/45 px-2.5 py-0.5 text-[13px] before:size-[7px] before:rounded-full before:content-['']";
/** The hero's own button: white on the tool's colour, in every theme. */
export const HeroButton = ({ children, ...rest }: { children: ReactNode; onClick: () => void; disabled?: boolean }) => (
  <Button className="mt-[22px] min-h-12 whitespace-normal border-white bg-white px-[22px] py-2.5 text-base font-semibold text-[#16171a] hover:border-white hover:bg-white/90 max-[700px]:w-full" {...rest}>{children}</Button>
);
/** A line in the coloured head, where a button would be. */
export const HeroNote = ({ children }: { children: ReactNode }) => <p className="mt-2.5 text-[14px] text-white/85">{children}</p>;

/** Installed: the way to connect it. */
export const HeroConnect = ({ busy, onPress }: { busy: boolean; onPress: () => void }) => <><HeroButton disabled={busy} onClick={onPress}>{B.connect}</HeroButton><HeroNote>{B.next}</HeroNote></>;

/** Under way. How far it is isn't known, so the bar goes by the time it usually takes, and stops short of the end. */
export function HeroProgress({ title, note }: { title: string; note: string }) {
  const [on, setOn] = useState(false);
  useEffect(() => { const t = setTimeout(() => setOn(true), 50); return () => clearTimeout(t); }, []);
  return (
    <div role="status">
      <div aria-hidden className="mb-3 mt-[26px] h-1.5 overflow-hidden rounded-full bg-white/25">
        <div className={cn("h-full rounded-full bg-white transition-[width] duration-[60s] ease-linear motion-reduce:transition-none", on ? "w-[90%] motion-reduce:w-1/2" : "w-0")} /></div>
      <b className="font-semibold">{title}</b><HeroNote>{note}</HeroNote>
    </div>
  );
}

/** pill: how it stands. act: the button or the progress in the coloured part. end: the button at the end. top: a message above it all. after: what
 *  stands between the coloured part and the features. */
export function BeforeInstall({ page, pill, good, act, end, top, after }: { page: BeforePage; pill: string; good?: boolean; act?: ReactNode; end?: ReactNode; top?: ReactNode; after?: ReactNode }) {
  // One that can't be had or can't be drawn is left out; without any, the text takes the whole width.
  const [gone, setGone] = useState<string[]>([]);
  const shots = page.shots.filter((s) => !gone.includes(s.src));
  const off = page.groups.some((g) => g.features.some((f) => f.off));
  return (
    <div className="flex max-w-[1080px] flex-col gap-5 [overflow-wrap:anywhere]" style={{ "--tool": page.color } as CSSProperties}>
      {top}
      <section className={cn("grid items-center gap-6 rounded-[14px] bg-[var(--tool)] px-[18px] py-6 text-white min-[701px]:gap-[34px] min-[701px]:rounded-[18px] min-[701px]:p-[34px]",
        shots.length > 0 && "lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]")}>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 font-medium"><span>{page.name}</span><span className={cn(PILL, good ? "before:bg-[#4ade80]" : "before:bg-white")}>{pill}</span></div>
          <h1 className="page-title mb-3 mt-3.5 text-[32px] leading-[1.08] [text-wrap:balance] min-[701px]:text-[40px]">{page.title}</h1>
          <p className="text-[17px] text-white/90 [text-wrap:pretty]">{page.lead}</p>
          {act}
        </div>
        {shots.length > 0 && <Pictures shots={shots} lost={(src) => setGone((all) => [...all, src])} />}
      </section>
      {after}
      <div className="mt-3.5 flex flex-wrap items-baseline justify-between gap-x-[18px] gap-y-1">
        <h2 className="page-title text-title">{B.all}</h2><p className="text-muted">{page.intro ?? `${B.label}${off ? ` ${B.offFirst}` : ""}`}</p></div>
      {page.groups.map((g, i) => (
        <Card key={i} className="px-4 py-[18px] sm:px-6 sm:py-[22px]">
          <h3 className="text-[19px] font-semibold text-[var(--tool)] dark:text-fg">{g.title}</h3>
          <ul className={cn("mt-4 grid gap-x-7 gap-y-4 min-[701px]:grid-cols-2 min-[701px]:gap-y-5", g.features.length !== 4 && "min-[901px]:grid-cols-3")}>
            {g.features.map((f, n) => (
              <li key={n} className="min-w-0"><b className="block text-base font-semibold">{f.title}</b><p className="mb-[7px] mt-0.5 text-[14.5px] text-muted">{f.text}</p>
                {[f.level, f.label].map((words, at) => words && <span key={at} className="mr-1.5 inline-block rounded-md bg-panel-2 px-2 py-px text-[12.5px]">{words}</span>)}
                {(f.off || f.tick) && <span className="inline-block rounded-md border border-line-2 px-[7px] text-[12.5px] text-muted">{f.tick ? B.tick : B.off}</span>}</li>))}
          </ul>
        </Card>))}
      <Card className="px-4 py-[18px] sm:p-6">
        <h2 className="page-title text-title">{page.how?.title ?? B.decide}</h2><p className="text-muted">{page.how?.text ?? B.choose}</p>
        <ul className="my-4 grid gap-x-7 gap-y-3.5 [grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr))]">
          {page.levels.map((l, i) => <li key={i}><b className="block text-base font-semibold">{l.title}</b>{l.text}</li>)}</ul>
        <p className="text-muted">{page.which}</p>
        {end && <div className="mt-[18px] max-[700px]:[&>button]:w-full">{end}</div>}
      </Card>
    </div>
  );
}

/** One picture at a time. All are asked for at once, so one that is missing has no button either. */
function Pictures({ shots, lost }: { shots: Shot[]; lost: (src: string) => void }) {
  const [picked, setPicked] = useState("");
  const at = shots.find((s) => s.src === picked) ?? shots[0];
  return (
    <div className="min-w-0">
      {shots.map((s) => <img key={s.src} src={s.src} alt={s.alt} width={s.width} height={s.height} hidden={s !== at} onError={() => lost(s.src)}
        className="h-auto w-full rounded-xl shadow-[0_18px_50px_rgb(0_0_0/.35)] [&[hidden]]:hidden" />)}
      {shots.length > 1 && <div role="group" aria-label={B.pictures} className="mt-3.5 flex flex-wrap gap-2">
        {shots.map((s) => <button key={s.src} type="button" aria-pressed={s === at} onClick={() => setPicked(s.src)}
          className={cn("touch-44 min-h-9 rounded-full border px-3.5 py-1 text-[14px]", s === at ? "border-white bg-white text-[#16171a]" : "border-white/40 text-white hover:border-white")}>{s.label}</button>)}</div>}
    </div>
  );
}
