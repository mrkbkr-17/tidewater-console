import type { ReactNode } from "react";
import { HELP_WORDS as W, type Drawing } from "./help-texts";

// The simple drawings beside a help step: where on AWS's page a button is, drawn with boxes.

/** What to look for, with a frame around it. */
const Framed = ({ children }: { children: ReactNode }) => (
  <span className="rounded-[7px] border-2 border-accent bg-panel px-[9px] py-[3px] font-semibold text-accent">{children}</span>
);
/** A grey bar in the place of words that do not matter. */
const Bar = () => <span className="h-2 w-[70px] rounded bg-line" />;

function body(d: Drawing): ReactNode {
  switch (d[0]) {
    case "top": return <div className="flex justify-end px-2.5 pb-3.5 pt-2"><Framed>{d[1]}</Framed></div>;
    case "menu": return (
      <div className="grid grid-cols-[130px_minmax(0,1fr)]">
        <div className="flex flex-col items-start gap-1.5 border-r border-line p-2.5">
          {d[1].map((line) => line === d[2] ? <Framed key={line}>{line}</Framed> : <span key={line} className="px-[9px] py-[3px]">{line}</span>)}
        </div>
        <div className="flex items-start justify-end p-3"><Framed>{d[3]}</Framed></div>
      </div>);
    case "tabs": return (
      <>
        <div className="flex flex-wrap gap-1.5 px-2.5 pt-2.5">{d[1].map((t) => t === d[2] ? <Framed key={t}>{t}</Framed> : <span key={t} className="px-[9px] py-[3px]">{t}</span>)}</div>
        <div className="p-3"><Framed>{d[3]}</Framed></div>
      </>);
    case "tick": return <div className="p-3"><Framed>☑ {d[1]}</Framed></div>;
    case "btn": return <div className="flex flex-wrap items-center gap-3 p-3"><span>{d[1]}</span><Framed>{d[2]}</Framed></div>;
  }
}

/** Where to look on AWS's page, in a few shapes of our own. Hidden from screen readers: the steps under it say the same. */
export function HelpDrawing({ drawing }: { drawing: Drawing }) {
  return (
    <div aria-hidden="true" data-testid="help-drawing" className="flex flex-col gap-1.5">
      <div className="overflow-hidden rounded-[10px] border border-line bg-[var(--bg)] text-xs text-muted">
        <div className="flex min-h-[34px] items-center justify-between bg-panel-2 px-2.5 py-[7px]">
          <Bar />{drawing[0] === "top" ? <Framed>Your name ▾</Framed> : <Bar />}
        </div>
        {body(drawing)}
      </div>
      <p className="text-caption text-muted">{W.drawing}</p>
    </div>
  );
}
