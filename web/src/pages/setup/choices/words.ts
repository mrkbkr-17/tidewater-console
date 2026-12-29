import { T } from "@/pages/setup/tools/words";

// The words of "What do you want to set up?" and "Check your choices". The server's own are in
// tidewater_console/setup_choices/words.py.

/** The words, by page. */
export const Y = {
  title: "Check your choices", titleOne: "Check your choice",
  lead: "Nothing has happened in AWS yet.",
  /** AWS sign-in is set up already. */ leadSignIn: "Your tools have changed nothing in AWS yet.",
  confirm: "Confirm and set up",
  back: "Back",
  change: "Change",
  /** What a tool may do. */
  ask: (name: string) => `What may Tidewater do with ${name}?`,
  /** For a tool that sends no list for each level. */ can: T.may.allCan,
  s3: { cost: "Cost: about $1 a month, plus AWS’s normal price for the files you store.",
    more: ["AWS lets Tidewater change the settings of every bucket in this account", "Tidewater itself only changes the buckets it made, and any you ask it to take over. Some settings affect files: clean-up rules remove old ones, and access rules decide who can open them."] },
  /** Amazon Redshift's tick, and what stands under its level. */
  make: { title: "Also let it make a warehouse", text: "Tick this if you have none yet. It can’t delete one. You see the price and confirm before anything is made.",
    yes: "It may also make a warehouse, once you confirm the price.", no: "It can’t make a warehouse." },
  /** What a level asks for, such as folders. The label and the line are the tool's. */
  asks: { optional: " (optional)", yes: "yes", no: "no" },
  rows: {
    admin: ["Admin name", "Already created. To change it, get a new setup code."],
    tools: ["Tools", "None", "You can add tools later from Home."],
    may: (name: string) => `${name}: what it may do`, get: (name: string) => `${name}: what you get`,
    signin: { name: "Sign-in", aws: "With AWS", admin: "With the admin account only", on: "Set up and turned on. Every tool uses it.", later: "Put off. Home shows how to finish it. Until then you sign in with the admin account." },
    region: ["Region", "Where Tidewater makes new things, such as buckets. You chose it with your AWS account, and all your tools use it."],
    account: ["Tidewater AWS account", "The account Tidewater manages. All your tools use it."],
    /** Of a tool that is added later. */
    tool: "Tool", mayOne: "What it may do", getOne: "What you get", regionOne: "You chose it in the first setup. All your tools use it.", accountOne: "The same as your other tools.", signinOne: "Stays as it is. Nothing to choose.",
  },
  open: "Not chosen yet",
  happens: {
    title: "What happens when you confirm",
    installs: (names: string) => `This installs ${names} on this computer. You don’t have to wait for it.`,
    each: (n: number) => `On AWS, you let Tidewater manage each tool, one after the other. That is ${n} short visits with the same steps each time, about 3 minutes each. Tidewater shows you every step.`,
    one: (name: string) => `On AWS, you let Tidewater manage ${name}. It takes about 5 minutes, and Tidewater shows you every step.`,
    none: "Tidewater saves your choices and opens Home. No tool is installed, and nothing more changes in AWS.",
    once: "Your tools use the AWS account and the sign-in you already set up. Nothing is asked again.",
  },
  /** The card behind "Change" beside the region. */
  region: { title: "Region", lead: "Where Tidewater makes new things, such as buckets. Usually the region closest to the people who’ll use them. If you’re not sure, keep the first one.", done: "Done" },
  /** The buttons of the pages where something is chosen, and the page for an installed tool that says something else than was confirmed. */
  next: { signin: "Next: choose how to sign in", account: "Next: the account Tidewater manages", signinAws: "Next: set up sign-in with AWS", tools: "Next: choose your tools", tool: (name: string) => `Next: what Tidewater may do with ${name}`, check: "Next: check your choices", checkOne: "Next: check your choice" },
  again: { title: (name: string) => `${name} needs your OK again`, lead: "What it may do has changed since you confirmed. This is its own list.",
    confirm: (name: string) => `Confirm for ${name}`, skip: "Skip for now" },
} as const;
