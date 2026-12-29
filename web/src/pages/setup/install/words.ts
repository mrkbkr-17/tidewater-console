// The words of the install pages, all in one place.

import { programName } from "@/lib/tool-program";
import { joined } from "@/lib/week";

/** "Amazon S3", "Amazon S3 and Amazon EC2", "Amazon S3, Amazon EC2 and Amazon Redshift". */
export const names = joined;
/** The same of the programs Tidewater installs: "Tidewater for Amazon S3 and Ledger". */
export const programs = (all: string[]) => names(all.map(programName));

/** The words, by page. */
export const I = {
  /** "What do you want to set up?" and "Add a tool". */
  choose: {
    title: "What do you want to set up?", label: "Tools",
    lead: "Tick one or more tools and choose what each may do. Or set up just the console now and add tools later from Home.",
    or: "Or", none: ["Just the Tidewater console", "No tool yet, and nothing to do in AWS for now. You add tools later from Home."],
    next: "Next: check your choices",
    /** By the tool's id: the line under its name. Another tool has the one of the list of tools (catalog.json). */
    lines: { s3: "Make private, encrypted buckets. See what they cost and who can open them", ec2: "See your servers and what they cost. Turn them on and off at set times",
      redshift: "See what your warehouse costs and who uses it. Pause it when it’s idle", ledger: "See what AWS costs you, and get an email before it goes over your limit" } as Record<string, string>,
  },
  add: { title: "Add a tool", lead: "Tidewater installs it on this computer. Sign-in stays as it is.", add: "Add", back: "Back to Home" },
  pills: { waiting: "Waiting", installing: "Installing", installed: "Installed", failed: "Not installed" },
  installing: { title: (all: string[]) => (all.length > 1 ? "Installing your tools" : `Installing ${programs(all)}`), lead: "You can close this page. The installation carries on." },
  done: { title: (all: string[]) => (all.length > 1 ? "Your tools are installed" : `${programs(all)} is installed`), lead: "Nothing has happened in AWS yet.", leadLater: "Nothing changes in AWS until you confirm it there.", next: "Continue",
    nextSignIn: "Next: set up sign-in with AWS", nextAws: (name: string) => `Next: let Tidewater manage ${name}` },
  failed: {
    title: (all: string[]) => `${programs(all)} ${all.length > 1 ? "weren’t" : "wasn’t"} installed`,
    no_connection: "This computer couldn’t reach apt.tidewater.tools. Check its internet connection, then try again.",
    failed_check: "The download failed its check, so it wasn’t installed.",
    failed_checks: "The download failed its check, so they weren’t installed.",
    other: "This computer stopped the installation.",
    said: "What this computer said",
    again: "Try again",
    without: (all: string[]) => `Continue without ${programs(all)}`,
  },
  hand: {
    title: "Install your tools with this command",
    lead: "Tidewater can’t install tools on this computer by itself.",
    label: "Run this command on that computer",
    command: (packages: string[]) => `sudo apt install -y ${packages.join(" ")}`,
    check: "Check again",
    missing: (all: string[]) => `${programs(all)} ${all.length > 1 ? "aren’t" : "isn’t"} installed yet. Run the command, then choose “Check again”.`,
  },
  /** The first card of "Confirm on AWS": the tools are installed while the person is on AWS. */
  card: {
    installing: (all: string[]) => `Tidewater is installing ${all.length > 1 ? "your tools" : programs(all)} on this computer`,
    done: (all: string[]) => (all.length > 1 ? "Your tools are installed on this computer" : `${programs(all)} is installed on this computer`),
    go: "You don’t have to wait. Go on with the steps below.",
    hand: "Tidewater can’t install tools on this computer by itself. Run this on that computer.",
    handGo: "You can do the AWS steps below in the meantime.",
    /** The setup file comes from the tool itself, so the first tool's steps can't stand here before it is installed. */
    soon: (name: string) => `The steps on AWS show here as soon as ${programName(name)} is installed.`,
    /** AWS's link came back before the tool was there to take it. */
    back: (name: string) => `Installing ${programName(name)}…`,
  },
  back: "Back",
} as const;
