// Every word of the first-run pages, in one place, so the wording and the screens are easy to change
// (docs/tool-steps.md). A sign-in on AWS's page is "allowed", since its button is called Allow.

import { OPERATE_PLACE } from "@/lib/menu-places";

/** The words, by page. */
export const W = {
  brand: "Setup",
  saved: "Your progress is saved. You can close this page and come back.",
  console: { "setup-code": "Setup code", owner: "Your sign-in" } as Record<string, string>,
  loading: "where setup stands",
  back: "Back",
  toConsole: "Back to the console",
  skip: "Skip for now",
  continue: "Continue",
  tryAgain: "Try again",
  goBackTo: "Do the earlier step again",
  details: "Details",
  pickOne: "Pick one",
  made: "Made",
  notMade: "Not made",
  makingNow: "Making it now",
  waitingItem: "Waiting",
  stepDone: "This step is done.",
  stepSkipped: "You skipped this step. You can still do it now.",
  partly: "What was made stays, and Try again carries on from there.",
  waitingTool: (name: string) => `${name} hasn’t started yet. Its setup steps show here once it answers.`,
  refusedTool: (name: string) => `${name} can’t be set up from here yet. In the console, ${OPERATE_PLACE} says why.`,
  doneTitle: "Setup is finished",
  doneLead: "This is what is set up now.",
  doneNext: (tools: string[]) => (tools.length ? `Next: open the console and choose ${tools.join(" or ")} in the menu.` : "Next: open the console."),
  /** The end of one tool's own setup, while another tool's still waits. */
  toolDone: (tool: string) => `${tool} is set up`,
  toolLater: (tool: string) => `${tool} is not fully set up`,
  toolLaterLead: "You skipped a step. You can do it later, from the list of steps in setup.",
  openConsole: "Open the console",
  noTools: "No tools are installed yet. To add one, install it with apt on the computer that runs Tidewater, for example:",
  noToolsCommand: "sudo apt install tidewater-s3",
  noToolsAfter: "Its setup steps show here the next time you sign in.",
  notReady: "The console isn’t set up yet. Finish the setup code and your sign-in first.",
  toSetup: "Go to setup",
  /** On Home, Needs you and the page headers while a setup step is still to do. */
  left: {
    head: "Setup is not finished yet.",
    need: (tool: string, aws: boolean) => (aws ? `Connect AWS to start using ${tool}.` : `Finish setting up ${tool}.`),
    go: "Finish setup",
  },
  ai: {
    button: "Get help from an AI assistant",
    title: "Get help from an AI assistant",
    lead: "Copy this and paste it into any AI assistant. It explains where you are and asks for one step at a time. Tidewater sends nothing itself.",
    copy: "Copy",
    foot: "Leave out passwords, codes, keys, account numbers and your sign-in address. Assistants can be wrong, so if one disagrees with this page, go by this page.",
  },
  doNow: "Do this step now",
} as const;
