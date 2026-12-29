import type { Help } from "@/pages/first-run/connect-words";
import type { PageWords } from "@/lib/tool-page";
import { OPERATE_PLACE } from "@/lib/menu-places";
import { programName } from "@/lib/tool-program";

// The words of a tool's own page. The pages that connect it are the first setup's (setup/tools/words.ts, setup/choices/words.ts). What a tool says of
// itself comes from the tool (docs/console-plugins.md).

/** By page. A word that is a function takes the tool's name. */
export const T = {
  notInstalled: "Not installed", off: "Off", notOn: "Not turned on", turnOnShort: "Turn on", mayDo: "What it may do",
  home: { title: (name?: string) => (name ? `Welcome, ${name}` : "Welcome"), sub: "Tidewater is ready. Pick a tool to start with. You can add the others any time.", tools: "Tools", open: "Open its page" },
  missing: {
    sub: "Not installed on this computer yet.", does: "What it does", install: "Install it",
    about: "It takes about a minute. Nothing changes in AWS.", button: (name: string) => `Install ${programName(name)}`,
    byHand: "Install it with this command", cannot: "Tidewater can’t install tools on this computer by itself.", how: "Run this command on the computer Tidewater is on.",
    waiting: (name: string) => `This page changes by itself when ${programName(name)} is installed.`,
    leave: "You can leave this page. The installation carries on.", other: "Another tool is being installed.", next: (name: string) => `${programName(name)} is next.`,
    starting: "It is installed and has not answered yet. This page changes by itself when it does.",
    notReady: "Not ready yet in this version.",
    refused: "It is installed, but it does not fit this console.", why: `See why under ${OPERATE_PLACE}`,
  },
  /** The page of a tool that describes itself; what is about the tool comes from the tool. */
  before: {
    pills: { not: "Not installed", now: "Installing", is: "Installed" },
    install: (full: string) => `Install ${full}`, again: "Install it again", hint: "It takes about a minute. Installing changes nothing in AWS.",
    leave: "It takes about a minute. You can leave this page.", connect: "Connect it to AWS",
    next: "It’s installed on this computer. Next, connect it to AWS. There you choose what it can do.",
    all: "Everything you can do with it", label: "The label shows the level it needs.", offFirst: "“Off at first” means you turn it on in Settings.", off: "Off at first", tick: "Only if you tick it in the setup",
    decide: "You decide what it may do", choose: "You choose a level when you connect it to AWS. You can change it later.", pictures: "Pictures",
    unread: "Tidewater can’t show this tool yet", unreadText: "It couldn’t read the list of tools. Check that this computer is online, then try again.", retry: "Try again",
  },
  offPage: {
    sub: "Installed, but not set up yet.",
    half: (at: string) => `Not set up yet. You stopped at “${at}”.`,
    setUp: (name: string) => `Set up ${name}`,
    /** one: there is nothing to pick. same: a tool that is connected already; without one that sentence is not said. */
    how: (name: string, one: boolean, same?: string) => `${programName(name)} is installed. Next, ${one ? "read" : "choose"} what it may do and confirm it on AWS.${same ? ` It uses the same sign-in, AWS account and region as ${same}.` : ""} Nothing changes in AWS until you confirm it there.`,
    carry: "Carry on where you were", kept: "Your answers are kept. If you already finished on AWS, the link there still works.",
    carryOn: "Carry on", again: "Start again", shows: "What shows here once it is on",
    owner: "Sign in with the admin account to turn it on.",  },
  on: { title: "What Tidewater may do here", change: "Change what it may do" },
  head: { change: "Change what Tidewater may do", setUp: (name: string) => `Set up ${name}`, later: "Finish later", close: "Close", leaveIt: "Leave it as it is", kept: "Your place is kept." },
  back: "Back",
  level: {
    // Under the levels of a tool that sends lists.
    never: "What Tidewater never does", aws: "What does AWS itself allow?",
  },
  aws: {
    titleChange: (name: string) => `Change what Tidewater may do with ${name}`, leadChange: "You upload a new setup file to the stack you already have. Nothing changes until you choose the Submit button.",
    undoChange: "To undo it, make the opposite choice in Tidewater and do this once more.",
    stack: "Open the stack in AWS", downloadNew: "Download the new setup file", againNew: "Download the new setup file again",
    download: "Download the setup file", again: "Download the setup file again",
    help: "Need help?", error: "Did AWS show an error?",
    noReturn: "The link on AWS didn’t bring me back",
  },
  paste: {
    label: "ConnectionValue",
  },
  confirm: { title: "Is this the right account?", lead: "AWS sent you back here. One check before anything is connected.",
    go: "Connect", busy: "Trying it…" },
  done: {
    may: "It may", open: (name: string) => `Open ${name}`,
    no: "AWS did not let Tidewater in yet.", noText: "A new role can take a minute to work. Nothing is lost.", can: "What you can do", again: "Test again", exact: "AWS’s exact answer",
  },
};

/** Did AWS show an error? */
export const errorHelp = (page: PageWords): Help => ({ title: T.aws.error, body: [
  [["p", "If AWS can’t make one of the things, it removes whatever it had started. Nothing is left half-made, and you can try again."]],
  [["h2", "Find the reason"], ["p", "Open the stack’s **Events** tab and look for the first line in red. The usual two:"]],
  [["b", "“not authorized to perform iam:CreateRole”"], ["muted", "Your AWS sign-in may not make roles. Use an administrator sign-in, or let the person who has one do it."]],
  [["b", `“${page.stack} already exists”`], ["muted", "Another Tidewater may be using this account. Deleting its stack cuts that computer off. Delete it only if it is left over from an earlier try."]],
  [["h2", "Then try again"], ["p", "Choose the **Delete** button on the failed stack, come back here, and open AWS from the first step again."]],
] });
