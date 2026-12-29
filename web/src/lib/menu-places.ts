// Places in the console's menu that texts send people to, named once so that a text and the menu never differ.
// The server's texts use the same words (plugins/menu_places.py).

/** The menu entry with every tool, its state and its agents. It has one page, so the menu shows no name under it. */
export const OPERATE = "Operate";
/** The same place inside a sentence: "look at the tool under Operate in the menu." */
export const OPERATE_PLACE = `${OPERATE} in the menu`;
