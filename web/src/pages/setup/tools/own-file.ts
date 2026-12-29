import type { View } from "@/pages/first-run/StepView";
import { CONFIRM, UPLOAD } from "./modes";

/** The setup file of a tool with its own turn-on step and no page of its own (with one: AwsBack.tsx), saved by the browser as S3's is. The tool sends it at the end of
 *  `details` on "Confirm on AWS", for the level and the region just picked; it is saved letter for letter, under the name the tool gives it. */
export interface OwnFile { name: string; text: string }

const START = "\n\n{\n";   // the file is the last thing in the details, after an empty line; inside it there is none

/** null: this page needs no file, or it did not come whole; the page is then as the tool sent it. */
export function ownFile(view: View | undefined, tool: string): OwnFile | null {
  const said = view?.details ?? "", at = said.lastIndexOf(START);
  if (view?.mode !== CONFIRM || at < 0 || !view.link?.url.includes(UPLOAD)) return null;
  const text = said.slice(at + 2);
  try {
    if (!(JSON.parse(text) as { Resources?: unknown }).Resources) return null;
  } catch { return null; }
  return { name: /\btidewater-[a-z0-9-]{1,60}\.json\b/.exec(said.slice(0, at))?.[0] ?? `tidewater-${tool}-setup.json`, text };
}

// The file that was saved, whole, for this browser tab: one made with other choices, or for another tool, is not the one that was saved.
const key = (tool: string) => `tw_own_file_${tool}`;
/** The file this tab saved for the tool, or null. */
export const savedFile = (tool: string) => { try { return sessionStorage.getItem(key(tool)); } catch { return null; } };
/** Remembers which file was saved, so the page knows it after a reload. */
export const keepSaved = (tool: string, text: string) => { try { sessionStorage.setItem(key(tool), text); } catch { /* asked again after a reload */ } };
