// What a page says when a tool sent something this console can't show: the same words everywhere, kept here once.
// The server has the second sentence too, for a page of a kind it does not know (UPDATE_MAY_HELP in tidewater_console/plugins/api.py).

/** Where to look, under or after each of these sentences. */
export const UPDATE_MAY_HELP = "An update may help: look under Settings > Updates.";

/** "This list can’t be shown." */
export const cantShow = (what: string) => `${what} can’t be shown.`;

/** Both sentences in one, for a place with a single line of text. */
export const cantShowHelp = (what: string) => `${cantShow(what)} ${UPDATE_MAY_HELP}`;

/** How much of something is missing: "One part of this page can’t be shown.", "3 parts of this page can’t be shown." */
export const leftOutWords = (n: number, of = "this page") => cantShowHelp(`${n === 1 ? "One part" : `${n} parts`} of ${of}`);
