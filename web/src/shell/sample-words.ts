// Every word that says "this is sample data", in one place (the sample copy plan, choices 2 and 5): the banner
// at the top of every page, the window's title, the menu, and the label on a tool's page that carries made-up data.
// Change a word here and it changes everywhere.

/** Those words. */
export const SAMPLE = {
  /** The one word for it, everywhere. */
  word: "Sample data",
  /** Short, where there is little room: the window's title and beside the product name in the menu. */
  short: "Sample",
  /** The banner, after the word. The last sentence is choice 5: nothing made here is kept. */
  banner: ": made-up people and made-up data. Nothing here reaches AWS. Changes you make are gone when the console restarts.",
  /** Settings > Updates, under the versions. */
  updates: "Sample data: these sets are made up.",
} as const;

/** The window's title: "Sample" first in a sample console, so its tab is never taken for the real one's. */
export const windowTitle = (page: string, product: string, sample: boolean | undefined) =>
  `${sample ? SAMPLE.short + " · " : ""}${page} · ${product}`;
