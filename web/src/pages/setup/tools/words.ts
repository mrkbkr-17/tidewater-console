// The words of the tools part of the first setup.

import { programName } from "@/lib/tool-program";

/** By page. A word that is a function takes a tool's name. */
export const T = {
  s3: "Amazon S3",
  pick: {
    title: "Which tools do you want?",
    /** Only when one tool is installed. */
    only: (name: string) => `${programName(name)} is the only tool installed. You can add others later.`,
    /** With more than one. */
    lead: "Choose one or more. You turn them on one at a time, and can add others later.",
  },
  /** By the tool's id: its name and the line under it. They come first, in this order; any other tool is listed by its own name. */
  tools: {
    s3: ["Amazon S3", "Make private, encrypted buckets. See what they cost and who can open them"],
    ec2: ["Amazon EC2", "See your servers and what they cost. Turn them on and off at set times"],
    redshift: ["Amazon Redshift", "See what your warehouse costs and who uses it. Pause it when it’s idle"],
  } as Record<string, readonly [name: string, line: string]>,
  next: (name: string) => `Next: turn on ${name}`,
  /** The way out of every page that waits for AWS. */ later: "Finish later",
  may: {
    title: "What Tidewater may do with Amazon S3",
    lead: "Nothing is made until you choose the Submit button on AWS’s own page.",
    /** Ledger. */ both: "Choose one or both. You can change this later.",
    inAccount: ["In AWS account ", ". "],
    another: "Use another account",
    noNumber: "In the AWS account you sign in to for this.",
    noAccount: "I don’t have an AWS account yet",
    can: ["Create buckets and manage their settings", "Show sizes, costs and the history of changes", "Delete a bucket, only when it’s empty",
      "Read your roles, users, groups and private networks"],
    cant: ["Open, copy, change or delete your files itself", "Change the rest of your account", "See your AWS password"],
    view: "AWS lets Tidewater change the settings of every bucket in this account. Tidewater itself only changes the buckets it made, and any you ask it to take over. Some settings affect files: clean-up rules remove old ones, and access rules decide who can open them.",
    cost: "Cost: about $1 a month, plus AWS’s normal price for the files you store.",
    undo: "To undo it: delete the stack named tidewater-s3 in AWS. Your buckets and files stay.",
    details: "All the details",
    /** On another tool's own page (ShortStep.tsx). */ costs: "What it costs",
    allCan: "Everything it can do",
    allCant: "Everything it can’t do",
    next: "Next: choose a region",
  },
  account: {
    title: "Which AWS account is for your buckets?",
    lead: "Tidewater manages Amazon S3 in this account, and the account pays AWS for the buckets.",
    signIn: "The account with your AWS sign-in",
    main: ". If this is your company’s main account, AWS advises keeping work out of it.",
    other: "Another account",
    wrong: "Type all twelve digits.",
    use: "Next: what Tidewater may do",
    fresh: "I need a new AWS account",
    unknown: "I don’t know the number",
  },
  /** On another tool's region page: which account, changed in its place. */
  forAccount: { for: "For this AWS account", change: "Change it", save: "Save", cancel: "Cancel", wrong: "Enter all 12 digits." },
  region: {
    title: "Where should new buckets be?",
    lead: "Usually the region closest to the people who’ll use the files.",
    label: "Region",
    help: "If you’re not sure, keep this one.",
    next: "Next: the steps on AWS",
  },
  confirm: {
    title: "Let Tidewater manage it", /** Each tool has its own page, file and stack. */ of: (name: string) => `Let Tidewater manage ${name}`,
    /** Amazon S3's own page. The steps are every tool's (setup/aws/words.ts). */
    s3: { open: "Open CloudFormation in AWS" },
    again: "Download the setup file again",
  },
  yes: {
    title: "Is this the AWS account you want to use?",
    account: "AWS account",
    check: "To check it, choose your name at the top right in AWS. The number there must be the same.",
    main: "If this is your company’s main account, AWS advises keeping work out of it.",
    yes: "Yes, test the connection",
    no: "No, it’s the wrong account",
  },
  /** The number typed beside a value from AWS. */
  number: { label: "Number of the AWS account you used", plain: "Account number", wrong: "Type all twelve digits." },
  /** "I need a new AWS account". */
  newAccount: {
    title: "Create your AWS account", lead: "AWS needs your card and your phone, so only you can do this. It takes about 10 minutes.",
    steps: ["Open AWS’s sign-up page and follow it to the end", "Choose a plan", "Come back here"], open: "Open AWS sign-up", plan: "The free plan is fine for trying Tidewater.",
  },
  /** After "No, it's the wrong account": the first tool only, as every later one uses its account. */
  notThis: {
    title: "Start again in another AWS account",
    off: (name: string) => `${name} is not turned on`,
    used: "Its setup file was used in this AWS account:",
    steps: [["Open the account you want Tidewater to manage"], ["Upload a new setup file there", "The first one no longer works. The next page has the new file, and each step."]] as const,
    next: "Next: the steps on AWS",
    after: "It was the right account",
  },
  /** A later tool whose stack was made in another account than the first tool's. */
  notHere: {
    lead: (name: string) => `${name} isn’t connected. Your other tools keep working.`, yours: "Your other tools use",
    one: (name: string) => `Tidewater manages one AWS account, so ${name} can’t be turned on from there.`,
    open: "Open CloudFormation in the account where you made the stack",
    pick: ["Choose the stack ", ", then the Delete button, then Delete again"], today: "Check that it was created today. An older one belongs to another Tidewater: leave it. It’s gone when it’s no longer in the list.",
  },
  other: {
    title: "AWS answered from a different account",
    lead: (name: string) => `Nothing is connected. ${name} stays off until you choose.`,
    gave: "You gave", used: (name: string) => `The setup file for ${name} was used in`, /** A pasted value: its account is not shown. */ hidden: "Another account",
    old: "This can happen with a setup file that was downloaded before the number was changed.",
    which: "Which account should Tidewater manage?",
    mine: ["", ", the one I gave"], mineText: "The setup file went to the wrong account. The next page shows how to start again in the right one.",
    /** The server only changes the number: AWS's link then connects. */
    theirs: ["", ", the one AWS answered from"], theirsText: "I gave the wrong number. Tidewater changes the number. Then open the link in the row FinishInTidewater on AWS once more.",
    right: "Next: start again in the right account", change: "Change the number", next: "Next",
    choose: "Next: choose the account",
    mistyped: "I entered the wrong number",
  },
  /** The stack in the account that is not wanted: folded on "This is a different AWS account" and on the last page. */
  remove: {
    title: "Remove the stack from account ",
    titleOther: "Remove the stack from the other account",
    when: (name: string) => `You can do this now, or when ${name} is on.`,
    unused: "Nothing uses it.",
    pick: ["Choose the stack ", "Check that it was created today. An older one belongs to another Tidewater: leave it."],
    del: ["Choose the Delete button, then Delete again", "It’s gone when ", " is no longer in the list. The encryption key stays, for about $1 a month."],
    key: ["To delete the key too, open Key Management Service", (region: string) => `Choose “Customer managed keys”. Tick the key created today with the description “Tidewater S3: bucket encryption in ${region}”. Another key may protect files you still use. Choose Key actions, “Schedule key deletion”, 7 days, then “Schedule deletion”.`] as const,
    file: "AWS also keeps the uploaded file, in a bucket whose name starts with cf-templates-. You can delete it there.",
  },
  on: {
    title: (name: string) => `${name} is on`,
    account: ["Tidewater manages this AWS account:"],
    found: (n: string) => (n === "0" ? "It found no buckets." : n === "1" ? "It found 1 bucket." : `It found ${n} buckets.`),
    pills: { on: "On", later: "Later", no: "Not picked" },
    showed: "What the test showed",
    undo: "To undo it: Settings, AWS connection.", like: "It uses the Tidewater AWS account, like your other tools:",
    password: "Keep the admin password safe. You sign in with it.",
    ready: "Tidewater is ready",   // with AWS_ON.line under it, when nothing follows
  },
} as const;