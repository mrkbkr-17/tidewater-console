// In place of the package react-style-singleton (vite.config.ts names this file for it; the pop-ups' scroll lock uses it).
// The package wrote a <style> into the page each time a pop-up opened, which the console's rule for styles holds back
// (tidewater_console/browser_safety.py): the page behind then scrolled. Here the same few rules go into a style sheet made
// by the script, which the rule lets by. Same three parts as the package, so what uses it needs no change.
import { useEffect } from "react";

type Made = { away: () => void };

function make(styles: string): Made | null {
  if (typeof document === "undefined") return null;
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(styles);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    return { away: () => { document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet); } };
  } catch {
    // A browser too old to make a sheet (before 2023): as the package did. Where the rule holds it back the pop-up still works.
    const tag = document.createElement("style");
    tag.append(document.createTextNode(styles));
    document.head.append(tag);
    return { away: () => tag.remove() };
  }
}

/** One sheet, there while anything asks for it: added by the first, taken away with the last. */
export const stylesheetSingleton = () => {
  let count = 0;
  let made: Made | null = null;
  return {
    add(styles: string) {
      if (count === 0) made = make(styles);
      count++;
    },
    remove() {
      count--;
      if (!count && made) { made.away(); made = null; }
    },
  };
};

/** The same as a hook: the sheet is there while a part that uses it is. */
export const styleHookSingleton = () => {
  const sheet = stylesheetSingleton();
  return (styles: string, isDynamic?: boolean) => {
    useEffect(() => {
      sheet.add(styles);
      return () => sheet.remove();
      // As the package: the styles are read again only when the caller says they change.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [styles && isDynamic]);
  };
};

/** The same as a part that draws nothing; the package's main export. */
export const styleSingleton = () => {
  const useStyle = styleHookSingleton();
  return ({ styles, dynamic }: { styles: string; dynamic?: boolean }) => {
    useStyle(styles, dynamic);
    return null;
  };
};
