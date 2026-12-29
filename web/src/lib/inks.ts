/** A state's or a series' colour for a bar, a dot or a line: a state's solid one, and the first chart colour for "accent" (styles/tokens.css). */
const DRAWN = new Map([["ok", "ok-solid"], ["warn", "warn-solid"], ["crit", "crit-solid"], ["accent", "cat-1"]]);
export const markInk = (name: string) => `rgb(var(--${DRAWN.get(name) ?? name}))`;
