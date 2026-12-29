import { Maximize, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Time } from "@/components/ui/time";
import { canFill, fillScreen, keepAwake, unfillScreen } from "@/lib/display";
import { clock, stampTitle, zoneName } from "@/lib/format";
import { useBare } from "@/shell/bare";

// The tablet view: a page meant to hang on a wall, read from across a room.

/** The time and date, big, in this device's zone. Not announced: a screen reader would hear it every minute. */
function BigClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const zone = zoneName(now);
  return (
    <div className="display-clock" data-testid="display-clock">
      <time className="display-time" dateTime={new Date(now).toISOString()} title={stampTitle(now, true)}>{clock(now)}</time>
      <span className="display-date">{new Date(now).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}{zone && ` · ${zone}`}</span>
    </div>
  );
}

/** A page in display mode: no menu, a big clock and date, then the page's own parts in larger type (styles/display.css). */
export function DisplayPage({ title, from, updatedAt, onLeave, children }: {
  title: string; from: string; updatedAt: number; onLeave: () => void; children: ReactNode;
}) {
  useBare();
  // The tablet's screen stays on while the page is open, where the browser allows it.
  useEffect(() => keepAwake(), []);
  const [full, setFull] = useState(() => !!document.fullscreenElement);
  useEffect(() => {
    const seen = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", seen);
    // However the page is left (Leave, Back, a link), the browser's full screen ends with it.
    return () => { document.removeEventListener("fullscreenchange", seen); unfillScreen(); };
  }, []);
  return (
    <div className="display-page" data-testid="display-page">
      <header className="display-head">
        <BigClock />
        <div className="display-side">
          <h1 className="display-title">{title}</h1>
          <p className="text-muted">From {from}{updatedAt > 0 && <> · updated <Time at={updatedAt} look="seconds" className="tabular-nums" /></>}</p>
          <div className="no-print flex flex-wrap gap-2">
            {canFill() && !full && <Button onClick={fillScreen}><Maximize className="size-4" aria-hidden />Full screen</Button>}
            <Button onClick={onLeave}><X className="size-4" aria-hidden />Leave tablet view</Button>
          </div>
        </div>
      </header>
      {children}
    </div>
  );
}
