// The first setup's pages in order. The one list: the bar "Step N of M" on top of every page is counted from it, and
// setup/order/state.ts leads through it. A side page (a new AWS account, a test that failed) is not in it and has no number.

/** The name of each page, as the bar on top says it. */
export const PATH = {
  install: "Install Tidewater", open: "Open the link", admin: "Create the admin account",   // the terminal, the browser's warning, and the server's own page (firstrun/web.py)
  signin: "How do you want to sign in?", account: "Which AWS account should Tidewater manage?",
  // Only with "With AWS".
  how: "Choose your AWS sign-in method", main: "Which AWS account has your AWS sign-in?", "turn-on": "Turn on IAM Identity Center", user: "Add yourself as a user",
  add: "Add Tidewater in AWS", maps: "Name and email settings in AWS", group: "Make the group for admins", assign: "Add admin users", test: "Test the sign-in", admins: "Turn on AWS sign-in?",
  // The tools.
  tools: "Choose your tools", check: "Check your choices", manage: "Let Tidewater manage your tools", ready: "Tidewater is ready",
} as const;
/** A page that has a number in "Step n of N". */
export type PathPage = keyof typeof PATH;

/** What the way depends on. root: IAM Identity Center is still to be turned on. tools: at least one is chosen, or that question has no answer yet. */
export interface Going { aws: boolean; root: boolean; tools: boolean }

/** The pages this person comes by, in order: without AWS sign-in, or without a tool, there are fewer. */
export const wayOf = ({ aws, root, tools }: Going): PathPage[] => ["install", "open", "admin", "signin", "account",
  ...(aws ? ["how", "main", ...(root ? ["turn-on", "user"] as const : []), "add", "maps", "group", "assign", "test", "admins"] as const : []),
  "tools", "check", ...(tools ? ["manage"] as const : []), "ready"];

/** "Step n of N", for a page that is on this way. */
export function stepOf(page: PathPage | undefined, going: Going): { n: number; of: number; name: string } | undefined {
  const way = wayOf(going), at = page ? way.indexOf(page) : -1;
  return at < 0 ? undefined : { n: at + 1, of: way.length, name: PATH[page!] };
}
