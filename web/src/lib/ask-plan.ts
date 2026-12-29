import { ApiError, getJson, postJson } from "@/lib/api";
import { cleanPluginList, waitingTools, type PlanAnswer } from "@/lib/plugins";

// A plan asked for while its tool is still starting: just after a restart of the console a
// tool that takes over a second to answer is "not plugged in just now", which would stop the card. A plan changes nothing,
// so it is asked for again by itself. An apply never is. A form opened from a button is a read, and waits the same way.

/** The server's one answer for a tool that is gone, still starting, or not for this person (plugins/api.py). */
const NOT_PLUGGED_IN = "This tool is not plugged in just now";
/** Milliseconds before a tool that is still starting is asked again. */
export const PLAN_AGAIN_MS = 1_000;
/** A tool that did not answer is asked again by the console every 5 seconds: time for two of those looks. */
export const PLAN_WAIT_MS = 12_000;

/** Whether waiting can help: the tool is there by now, or one is still waited for (only the team's list says which). */
async function mayCome(plugin: string): Promise<boolean> {
  const list = await getJson<unknown>("/api/v1/plugins").then(cleanPluginList).catch(() => undefined);
  if (!list) return false;
  if (list.plugins.some((p) => p.id === plugin)) return true;
  return list.registered ? waitingTools(list).some((r) => r.id === plugin) : !!list.waiting;
}

/** Asks a tool for something that changes nothing, again and again while the tool is still starting. `wanted` turns false when
 *  its card was closed or its page left: then it is not asked for again. */
export async function onceStarted<T>(plugin: string, ask: () => Promise<T>, wanted: () => boolean): Promise<T> {
  const end = Date.now() + PLAN_WAIT_MS;
  for (;;) {
    try {
      return await ask();
    } catch (e) {
      const starting = e instanceof ApiError && e.status === 404 && e.message.startsWith(NOT_PLUGGED_IN);
      if (!starting || Date.now() >= end || !wanted() || !(await mayCome(plugin))) throw e;
      await new Promise((go) => setTimeout(go, PLAN_AGAIN_MS));
      if (!wanted()) throw e;
    }
  }
}

/** The plan for a change. */
export const askPlan = (plugin: string, body: unknown, wanted: () => boolean) =>
  onceStarted(plugin, () => postJson<PlanAnswer>(`/api/v1/plugins/${encodeURIComponent(plugin)}/plan`, body), wanted);
