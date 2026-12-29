import { Palette } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { applyTheme, onThemeChange, savedTheme, type Theme } from "@/lib/theme";

/** The theme in use, kept in step with the page's picker and other tabs. */
export function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(() => savedTheme());
  useEffect(() => onThemeChange(setTheme), []);
  return [theme, (t: Theme) => { applyTheme(t); setTheme(t); }];
}

/**
 * "Theme", to Settings > Appearance, where the looks are picked (eight looks do not fit a row of
 * buttons in a 200 px menu). A row of the "Signed in as" box, above Sign out, which gives it that
 * button's look. iconOnly: where there is no room for the word, which is then its name.
 */
export function ThemeLink({ className, onClick, iconOnly = false }: { className?: string; onClick?: () => void; iconOnly?: boolean }) {
  return (
    <Link to="/settings/appearance" onClick={onClick} className={className} {...(iconOnly ? { "aria-label": "Theme", title: "Theme" } : {})}>
      {iconOnly ? <Palette className="size-3.5" strokeWidth={1.6} aria-hidden /> : "Theme"}
    </Link>
  );
}
