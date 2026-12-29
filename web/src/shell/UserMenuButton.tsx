import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { OutLink } from "@/components/ui/out-link";
import { Sheet } from "@/components/ui/sheet";
import { useMe } from "@/lib/queries";
import { initials, UserCard } from "./UserCard";

/**
 * On a phone, who you are (with Theme and Sign out) folds into one round button in the top bar
 * that opens the user card in the pop-up card (console-layout.md: Needs you comes first on a phone).
 */
export function UserMenuButton() {
  const me = useMe();
  const [open, setOpen] = useState(false);
  const name = me.data?.person?.name;
  if (!name) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`You: ${name}`}
        className="touch-44 grid size-[34px] shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-semibold text-accent md:hidden">
        <span aria-hidden>{initials(name)}</span>
      </button>
      <Sheet open={open} onOpenChange={setOpen} title="You"><div className="flex flex-col gap-3"><UserCard onGo={() => setOpen(false)} />
        {/* Other screens (a buyer setting) are in the menu on a computer; on a phone they are here. */}
        {!!me.data?.other_screens?.length && (
          <nav aria-label="Other screens (phone)" className="flex flex-col gap-1">
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">Other screens</div>
            {me.data.other_screens.map((o) => (
              <OutLink key={o.url + o.label} href={o.url}
                className="touch-44 flex items-center gap-2 rounded-control px-2.5 py-2 hover:bg-panel-2">
                {o.label}<ExternalLink className="ms-auto size-3.5 text-muted" aria-label="opens in a new tab" />
              </OutLink>
            ))}
          </nav>
        )}
      </div></Sheet>
    </>
  );
}
