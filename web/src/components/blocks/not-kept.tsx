import { useEffect, useState } from "react";
import { canKeep, onKeepChange } from "@/lib/stored";

/** Whether this browser keeps the console's choices now (checked when shown, and again whenever a save fails or works). */
export function useCanKeep(): boolean {
  const [ok, setOk] = useState(canKeep);
  useEffect(() => onKeepChange(setOk), []);
  return ok;
}

/**
 * A plain line where a choice is kept in this browser (Settings > Appearance, Customize Home), shown only when the
 * browser will not keep it: storage off (private mode, site data blocked) or full. The choice still works for this
 * visit; `after` says what a reload shows instead.
 */
export function NotKept({ after }: { after: string }) {
  const ok = useCanKeep();
  if (ok) return null;
  return (
    <p className="rounded-card border border-line bg-warn-soft px-4 py-3 text-[13.5px] text-warn" role="status" data-testid="not-kept">
      This browser is not keeping the console's choices just now (its storage is off or full), so this choice lasts until the page is reloaded. {after}
    </p>
  );
}
