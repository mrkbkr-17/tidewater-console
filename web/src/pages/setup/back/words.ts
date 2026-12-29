// The page for the window that does not go on.
export const W = {
  tool: (name: string) => `${name}: done on AWS`,
  /** The budget, the sign-in test, and where nobody is signed in: no tool to name. */
  title: "Done",
  lead: "Go on in the Tidewater window you started from. It already shows the next step. You can close this window.",
  /** AWS's link could not be used: nothing is done yet. */
  unfinished: "Go back to the Tidewater window you started in. It tells you what to do next. You can close this window.",
  lost: "Can’t find that window?",
  here: "Go on here instead",
  loading: "the page",
} as const;
