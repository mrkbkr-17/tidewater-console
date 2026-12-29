import * as Dialog from "@radix-ui/react-dialog";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { Sheet } from "./sheet";

/**
 * Asks before an action that changes something, in the one pop-up card (ui/sheet.tsx).
 * The server still decides whether it is allowed.
 */
export function Confirm({ open, onOpenChange, title, body, action, danger, tone, other, cancel = "Cancel", onConfirm }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; body: ReactNode; action: string; danger?: boolean;
  onConfirm: () => void;
  /** The words on the button that changes nothing, where "Cancel" would not say what stays. */ cancel?: string;
  /** The red line at the top without the red button: it stops something, and can be taken back. */ tone?: "crit";
  /** Another way out, between Cancel and the action. */ other?: { label: string; onClick: () => void };
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={title} tone={danger ? "crit" : tone}
      footer={(
        <div className={cn("flex justify-end gap-2", other && "flex-wrap max-md:[&>*]:flex-auto")}>
          <Dialog.Close asChild><Button>{cancel}</Button></Dialog.Close>
          {other && <Button onClick={other.onClick}>{other.label}</Button>}
          <Button variant={danger ? "danger" : "primary"} onClick={() => { onConfirm(); onOpenChange(false); }}>{action}</Button>
        </div>
      )}>
      <div className="text-muted">{body}</div>
    </Sheet>
  );
}
