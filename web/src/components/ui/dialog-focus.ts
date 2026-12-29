import { useRef } from "react";
import { giveBack, lastOutside } from "@/lib/focus";

// Controlled dialogs can open from many places, without a Radix Dialog.Trigger.
export function useDialogFocus() {
  const origins = useRef<(HTMLElement | null)[]>([]);
  return {
    onOpenAutoFocus(event: Event) {
      const active = document.activeElement;
      origins.current = [active instanceof HTMLElement && active !== document.body ? active : null, lastOutside()];
      const host = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
      const field = host?.querySelector<HTMLElement>("[data-initial-focus]");
      // A field that cannot take focus (switched off, say) must not leave the keyboard on the page behind: fall
      // back to the card itself, which takes focus and then lets Tab go to its first control.
      if (field && !field.matches(":disabled")) {
        event.preventDefault();
        field.focus();
        if (host && !host.contains(document.activeElement)) host.focus();
      }
    },
    onCloseAutoFocus(event: Event) {
      event.preventDefault();
      giveBack(origins.current);
      origins.current = [];
    },
  };
}
