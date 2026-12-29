import { useState } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { lookIn } from "@/lib/api";
import { useOnce } from "@/lib/once";

/** Reload, once the console is seen to answer: with it away, the browser would put its own error page here, and everything typed on
 *  the console's pages would be gone. Nor while it answers busy: the reload would be refused too and put the console's small busy
 *  page here. */
export function ReloadButton({ label = "Reload", variant }: { label?: string; variant?: ButtonProps["variant"] }) {
  const once = useOnce();
  const [asking, setAsking] = useState(false);
  const [away, setAway] = useState<"" | "not answering" | "busy">("");
  const press = () => once(async () => {
    setAsking(true);
    setAway("");
    const seen = await lookIn();
    setAsking(false);
    if (seen.busy !== undefined) setAway("busy");
    else if (seen.who === undefined) setAway("not answering");
    else window.location.reload();
  });
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Button type="button" variant={variant} onClick={press} aria-disabled={asking || undefined} aria-busy={asking || undefined}>{label}</Button>
      <span aria-live="polite" className="text-caption text-muted">{away && `The console is ${away}, so this page wasn’t reloaded. Try again in a minute.`}</span>
    </div>
  );
}
