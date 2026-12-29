import { LEDGER } from "@/lib/ledger";
import { useQueryClient } from "@tanstack/react-query";
import { ANY_BUDGET, BUDGET_ITEM, type OwnNeed } from "@/components/blocks/needs-count";
import { ApiError, postJson } from "@/lib/api";
import { DAY_MS, hideOwn, hold, needKey, noteWaiting, release, showOwn } from "@/lib/not-now";
import type { PluginNeed } from "@/lib/plugins";
import { saysNo } from "@/lib/own-words";
import { useToast } from "@/shell/toast";

/** The key of the choice that hides an item (docs/console-plugins.md, "Not now"). */
export const LATER = "later";
/** Whether the tool lets this item be hidden for now. */
export const mayWait = (n: PluginNeed) => !!n.snooze || !!n.choices?.some((c) => c.key === LATER);
const HIDDEN = "Hidden until tomorrow.";

/** "Not now", with Undo. No tool can take an answer back, so it is sent only once the Undo has gone; until then the item is only hidden here. */
export function useNotNow() {
  const toast = useToast(), qc = useQueryClient();
  const own = (n: OwnNeed) => { hideOwn(n.key); toast(HIDDEN, "ok", { undo: () => showOwn(n.key) }); };
  const tool = (n: PluginNeed) => {
    const key = needKey(n);
    const send = async () => {
      try {
        const r = await postJson<{ status: string; message?: string }>(`/api/v1/plugins/${encodeURIComponent(n.plugin)}/needs/${encodeURIComponent(n.id)}/answer`,
          { ...(n.snooze ? { snooze_until: new Date(Date.now() + DAY_MS).toISOString() } : { choice: LATER }), ...(n.seen ? { seen: n.seen } : {}) });
        if (saysNo(r.status)) toast(r.message || r.status, "warn");
        else noteWaiting(key);
      } catch (e) {
        toast(e instanceof Error ? e.message : "The answer could not be sent.", e instanceof ApiError && e.status < 500 ? "warn" : "crit");
      }
      // Read again before it is let go, so it does not come back for a moment.
      await qc.invalidateQueries({ queryKey: ["plugins", "needs"] }).catch(() => undefined);
      release(key);
    };
    // Costs' own item about the budget stands in for the console's: hidden, that one must not come up in its place.
    const twin = n.plugin === LEDGER && BUDGET_ITEM.test(n.id) ? ANY_BUDGET : "";
    if (twin) hideOwn(twin);
    hold(key);
    toast(HIDDEN, "ok", { undo: () => { release(key); if (twin) showOwn(twin); }, gone: () => void send() });
  };
  return { own, tool };
}
