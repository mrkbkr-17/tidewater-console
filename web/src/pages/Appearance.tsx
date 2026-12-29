import { Check } from "lucide-react";
import { PageHead } from "@/components/blocks/page-head";
import { Card } from "@/components/ui/card";
import { useTheme } from "@/components/ui/theme-switch";
import { NotKept } from "@/components/blocks/not-kept";
import { arrowKeys } from "@/lib/focus";
import { THEMES, type Theme } from "@/lib/theme";
import { cn } from "@/lib/utils";

/** Each theme's own colours for its small picture (fixed, so every picture shows its theme whatever is in use): the page,
 *  a card, its line, words, faint words and the solid accent, as in styles/tokens.css. */
const LOOK: Record<Theme, { bg: string; panel: string; line: string; fg: string; muted: string; accent: string }> = {
  light: { bg: "#f6f5f2", panel: "#ffffff", line: "#e3e1da", fg: "#16171a", muted: "#676970", accent: "#2459d6" },
  cool: { bg: "#f4f6f9", panel: "#ffffff", line: "#e0e4ea", fg: "#14171c", muted: "#626876", accent: "#1f5fd0" },
  tide: { bg: "#f4f8f7", panel: "#ffffff", line: "#cfdfdc", fg: "#0f2a2e", muted: "#536d70", accent: "#0b6e73" },
  slate: { bg: "#2e3440", panel: "#3b4252", line: "#4c566a", fg: "#eceff4", muted: "#bcc4d2", accent: "#569afd" },
  dark: { bg: "#0b0c0f", panel: "#14161b", line: "#262830", fg: "#ececf1", muted: "#8f93a0", accent: "#3d8bfd" },
  dim: { bg: "#22262d", panel: "#2b3038", line: "#3d444f", fg: "#e3e7ee", muted: "#a3abb8", accent: "#438efd" },
  midnight: { bg: "#0b1020", panel: "#121a2e", line: "#232e4a", fg: "#e8ecf6", muted: "#8c97b2", accent: "#3d8bfd" },
  "contrast-dark": { bg: "#000000", panel: "#0b0c0f", line: "#82858f", fg: "#ffffff", muted: "#bec1cb", accent: "#3d8bfd" },
  "color-safe": { bg: "#f4f6f9", panel: "#ffffff", line: "#e0e4ea", fg: "#14171c", muted: "#626876", accent: "#12305e" },
};

function Mini({ look }: { look: Theme }) {
  const c = LOOK[look];
  return (
    <div className="theme-sample flex h-full w-full gap-1.5 p-2" style={{ background: c.bg }}>
      <div className="flex w-1/4 flex-col gap-1 rounded-[4px] p-1" style={{ background: c.panel, border: `1px solid ${c.line}` }}>
        <i className="h-1.5 rounded-full" style={{ background: c.accent }} />
        <i className="h-1 w-3/4 rounded-full" style={{ background: c.muted }} />
        <i className="h-1 w-2/3 rounded-full" style={{ background: c.muted }} />
      </div>
      <div className="flex flex-1 flex-col gap-1.5">
        <i className="h-2 w-1/2 rounded-full" style={{ background: c.fg }} />
        <div className="flex flex-1 gap-1.5">
          {[0, 1].map((k) => (
            <div key={k} className="flex flex-1 flex-col justify-end gap-1 rounded-[4px] p-1.5" style={{ background: c.panel, border: `1px solid ${c.line}` }}>
              <i className="h-2.5 w-1/2 rounded-[2px]" style={{ background: k ? c.accent : c.fg }} />
              <i className="h-1 w-3/4 rounded-full" style={{ background: c.muted }} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Settings > Appearance (everyone): the theme for this browser, with a picture and a word on each (the link
 * "Theme" at the menu's foot leads here). Nothing is saved on the server; another browser keeps its own choice.
 */
export function AppearancePage() {
  const [theme, choose] = useTheme();
  return (
    <div className="flex flex-col gap-5">
      <PageHead title="Appearance" pills={false} sub="How the console looks in this browser. Other browsers and devices keep their own choice." />
      <NotKept after="After that, the console opens in Light." />
      <Card>
        <div role="radiogroup" aria-label="Theme" data-setting="theme" onKeyDown={arrowKeys("radio")} className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(12.5rem, 100%), 1fr))" }}>
          {THEMES.map((t) => {
            const on = theme === t.value;
            return (
              <button key={t.value} type="button" role="radio" aria-checked={on} onClick={() => choose(t.value)}
                className={cn("touch-44 flex flex-col overflow-hidden rounded-tile border text-start transition-colors",
                  on ? "border-accent ring-1 ring-accent" : "border-line hover:border-line-2")}>
                <span className="block h-[92px] w-full border-b border-line" aria-hidden><Mini look={t.value} /></span>
                <span className="flex flex-col gap-0.5 p-3">
                  <span className="flex items-center gap-1.5 font-medium">
                    {t.label}
                    {on && <Check className="size-4 text-accent" aria-hidden />}
                  </span>
                  <span className="text-caption text-muted">{t.about}</span>
                </span>
              </button>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
