// Tailwind's colours point at the console-look.md tokens (CSS variables), so a buyer's
// theme changes every colour without a rebuild (core principle 13).
/** @type {import('tailwindcss').Config} */
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  // The dark looks (lib/theme.ts); keep in step with tokens.css and contrast.css.
  darkMode: ["selector", ':is([data-theme="slate"], [data-theme="dark"], [data-theme="dim"], [data-theme="midnight"], [data-theme="contrast-dark"])'],
  theme: {
    extend: {
      colors: {
        bg: token("bg"), panel: token("panel"), "panel-2": token("panel-2"), line: token("line"), "line-2": token("line-2"),
        fg: token("fg"), muted: token("muted"), faint: token("faint"),
        accent: token("accent"), "accent-solid": token("accent-solid"), field: token("field"), "accent-soft": token("accent-soft"), "on-accent": token("on-accent"),
        ok: token("ok"), warn: token("warn"), crit: token("crit"), info: token("info"),
        pink: token("pink"), blue: token("blue"), teal: token("teal"),
      },
      // A ground is the solid colour; words and lines take the plain one. "-deep": a fill with small words on it, which the solid
      // one is too light for. "-soft": a message or a pill, a plain card whose bar or dot is drawn in styles/states.css.
      backgroundColor: {
        chart: token("cat-1"), accent: token("accent-solid"), ok: token("ok-solid"), warn: token("warn-solid"), crit: token("crit-solid"),
        "ok-deep": token("ok"), "warn-deep": token("warn"), "crit-deep": token("crit"),
        "ok-soft": token("panel"), "warn-soft": token("panel"), "crit-soft": token("panel"), "info-soft": token("panel"),
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
        serif: ["var(--font-serif)", "Georgia", "serif"],
      },
      borderRadius: { card: "var(--radius-card)", area: "var(--radius-area)", tile: "var(--radius-tile)", control: "var(--radius-control)" },
      fontSize: { body: ["13.5px", "1.45"], caption: ["12px", "1.4"], title: ["28px", "1.1"] },
    },
  },
  plugins: [],
};
