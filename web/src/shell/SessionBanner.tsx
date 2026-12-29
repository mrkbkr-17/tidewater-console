import { FlaskConical, TriangleAlert } from "lucide-react";
import type { Me } from "@/lib/types";
import { SAMPLE } from "./sample-words";

/** Sample data: made-up people and data, nothing reaches a cloud, nothing is kept. Always said at the top. */
export function SessionBanner({ me }: { me?: Me }) {
  if (!me?.sample) return null;
  return (
    <div role="status" className="sample-banner flex items-center gap-2 border-b border-line bg-info-soft px-4 py-2 text-[13px] text-info md:px-6">
      <FlaskConical className="size-4 shrink-0" aria-hidden />
      <span><strong className="font-semibold">{SAMPLE.word}</strong>{SAMPLE.banner}</span>
    </div>
  );
}

/** The settings file is damaged: the console started all the same, and says which file and key until it is put right. */
export function SettingsFileBanner({ me }: { me?: Me }) {
  if (typeof me?.settings_problem !== "string" || !me.settings_problem) return null;
  return (
    <div role="status" data-testid="settings-problem" className="no-print flex items-center gap-2 border-b border-line bg-warn-soft px-4 py-2 text-[13px] text-warn md:px-6">
      <TriangleAlert className="size-4 shrink-0" aria-hidden />
      <span className="min-w-0 [overflow-wrap:anywhere]">{me.settings_problem}</span>
    </div>
  );
}
