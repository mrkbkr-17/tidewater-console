import { ChevronRight, Search } from "lucide-react";
import type { ReactNode } from "react";
import type { Me } from "@/lib/types";
import { held } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";

/** Sticky top bar: breadcrumb, search (opens the command menu), the environment label when one is set, Now. The theme switch sits at the
 *  menu's foot and the Live pill in each page's header. */
export function TopBar({ me, crumbs, onSearch, now }: { me?: Me; crumbs: string[]; onSearch: () => void; now?: ReactNode }) {
  const env = me?.environment;
  return (
    <header className="no-print sticky top-0 z-20 flex h-[60px] items-center gap-2 border-b border-line bg-[var(--glass)] px-4 md:px-6">
      <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 whitespace-nowrap text-[13px] text-muted sm:flex">
        {crumbs.map((c, i) => (
          <span key={c + i} className="flex min-w-0 items-center gap-1.5">
            {i > 0 && <ChevronRight className="rtl:-scale-x-100 size-3.5 shrink-0" aria-hidden />}
            <span className={cn("truncate", i === crumbs.length - 1 && "font-medium text-fg")}>{c}</span>
          </span>
        ))}
      </nav>
      {/* The search box gives way first, so the bar is never wider than a small phone. */}
      <button type="button" onClick={onSearch} aria-keyshortcuts="Control+K Meta+K /"
        className="touch-44 ms-auto flex h-[34px] min-w-0 max-w-[17rem] flex-1 items-center gap-2 rounded-control border border-line bg-panel px-3 text-[13px] text-muted">
        <Search className="size-4 shrink-0" aria-hidden />
        <span className="truncate">Search or jump to</span>
        <kbd className="ms-auto rtl:me-auto rtl:ms-0 hidden shrink-0 text-[11px] lg:inline">{held()} K</kbd>
      </button>
      {env?.name && (
        <span title="From the environment setting"
          className={cn("inline-flex min-w-0 max-w-[40%] shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset",
            env.is_prod ? "bg-crit-soft text-crit ring-line-2" : "bg-info-soft text-info ring-line-2")}>
          <span aria-hidden className={cn("size-[6px] shrink-0 rounded-full", env.is_prod ? "bg-crit" : "bg-info")} />
          <span className="truncate">{env.name}</span>
        </span>
      )}
      {now}
    </header>
  );
}
