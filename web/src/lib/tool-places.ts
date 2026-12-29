import { settingsPath, tabPath, type PluginInfo } from "@/lib/plugins";
import { SCREENS } from "@/lib/setup-screens";

/** Another screen of the console, by the word a tool's button sends (`goes`). A word that is not here has no screen in this console
 *  yet, and its button is not drawn. A new screen adds its line here. */
const PLACES: Record<string, (tool: string, sample: boolean) => string> = {
  ...SCREENS,   // the ones a settings page leads to as well
  settings: (tool) => settingsPath(tool),
};
/** The address of that screen for this tool; "" when there is none. */
export const placeOf = (goes: string, tool: string, sample: boolean) => (Object.hasOwn(PLACES, goes) ? PLACES[goes](tool, sample) : "");

/** One of the tool's own pages, by the address a button sends (`opens`): the tab that shows it, when there is one. */
export const tabOf = (opens: string, tool?: PluginInfo) => {
  const tab = opens ? tool?.tabs?.find((t) => t.source === opens) : undefined;
  return tool && tab ? tabPath(tool.id, tab.key) : "";
};
