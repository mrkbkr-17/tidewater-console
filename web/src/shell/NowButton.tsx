import { Activity } from "lucide-react";
import { useState } from "react";
import { useLocation } from "react-router-dom";
import { StatusBox, useNowTone } from "@/components/blocks/status-box";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { markInk } from "@/lib/inks";
import type { Me } from "@/lib/types";

/** The top bar's Now button (console-layout.md): the status box in the pop-up card, on every page but Home (which shows it). */
export function NowButton({ me }: { me?: Me }) {
  const now = useNowTone(me);
  const [open, setOpen] = useState(false);
  const onHome = useLocation().pathname.replace(/\/+$/, "") === "";
  if (!now.team || onHome) return null;
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)} aria-label="Now: what the tools are doing" className="shrink-0 gap-1.5">
        <Activity className="size-4" aria-hidden />
        <span className="hidden sm:inline">Now</span>
        <span aria-hidden className="size-2 rounded-full" style={{ background: markInk(now.tone) }} />
      </Button>
      <Sheet open={open} onOpenChange={setOpen} title="Now"><StatusBox me={me} className="border-0 p-0 shadow-none" /></Sheet>
    </>
  );
}
