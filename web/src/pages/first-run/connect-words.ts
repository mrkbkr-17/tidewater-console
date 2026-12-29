// Every word of Connect AWS in one visit. Two marks in a text: **bold** and `a name in AWS`.

/** Which account is used: one that is there, a new one, or none yet. */
export type Path = "have" | "new" | "none";
/** The stack the setup file of Amazon S3 makes. */
export const STACK = "tidewater-s3";
/** The stack of a computer connected before: what is meant where the tool says no name. */
export const OLD_STACK = "tidewater";
/** "open" is the pages' own, not the step's: "Open the new account", before "On AWS". */
export type Page = "intro" | "which" | "signup" | "details" | "open" | "aws" | "confirm" | "paste" | "done";

/** The server's list (tool_steps/connect_step.py says where it was read and when); a test holds the two together. */
export const REGIONS: Record<string, string> = {
  "us-east-1": "US East (N. Virginia)", "us-east-2": "US East (Ohio)", "us-west-1": "US West (N. California)", "us-west-2": "US West (Oregon)",
  "af-south-1": "Africa (Cape Town)", "ap-east-1": "Asia Pacific (Hong Kong)", "ap-south-2": "Asia Pacific (Hyderabad)",
  "ap-southeast-3": "Asia Pacific (Jakarta)", "ap-southeast-5": "Asia Pacific (Malaysia)", "ap-southeast-4": "Asia Pacific (Melbourne)",
  "ap-south-1": "Asia Pacific (Mumbai)", "ap-southeast-6": "Asia Pacific (New Zealand)", "ap-northeast-3": "Asia Pacific (Osaka)",
  "ap-northeast-2": "Asia Pacific (Seoul)", "ap-southeast-1": "Asia Pacific (Singapore)", "ap-southeast-2": "Asia Pacific (Sydney)",
  "ap-east-2": "Asia Pacific (Taipei)", "ap-southeast-7": "Asia Pacific (Thailand)", "ap-northeast-1": "Asia Pacific (Tokyo)",
  "ca-central-1": "Canada (Central)", "ca-west-1": "Canada West (Calgary)", "eu-central-1": "Europe (Frankfurt)", "eu-west-1": "Europe (Ireland)",
  "eu-west-2": "Europe (London)", "eu-south-1": "Europe (Milan)", "eu-west-3": "Europe (Paris)", "eu-south-2": "Europe (Spain)",
  "eu-north-1": "Europe (Stockholm)", "eu-central-2": "Europe (Zurich)", "il-central-1": "Israel (Tel Aviv)", "mx-central-1": "Mexico (Central)",
  "me-south-1": "Middle East (Bahrain)", "me-central-1": "Middle East (UAE)", "sa-east-1": "South America (São Paulo)",
};
/** The ones AWS keeps off in an account until someone turns them on ("Opt-in status: Required" in AWS's list of regions, as read in December 2026). */
export const OFF_AT_FIRST: ReadonlySet<string> = new Set([
  "af-south-1", "ap-east-1", "ap-south-2", "ap-southeast-3", "ap-southeast-5", "ap-southeast-4", "ap-southeast-6", "ap-east-2", "ap-southeast-7",
  "ca-west-1", "eu-south-1", "eu-south-2", "eu-central-2", "il-central-1", "mx-central-1", "me-south-1", "me-central-1",
]);
/** "Europe (Ireland), eu-west-1"; a region that is not on the list as it is. */
export const regionName = (r: string) => (REGIONS[r] ? `${REGIONS[r]}, ${r}` : r);

type Row = readonly [title: string, text: string];
/** What the stack makes: what it is, its name in AWS, what it costs. */
type Made = readonly [what: string, name: string, cost: string];
const MADE: readonly Made[] = [
  ["A role that only Tidewater uses", "tidewater-buckets", "Free"],
  ["A way for this computer to sign in by itself", "tidewater-this-computer", "Free"],
  ["A key that encrypts your buckets", "alias/tidewater-buckets", "About $1 a month"],
];
/** The words, by page. */
export const C = {
  brand: "Tidewater",
  setup: "Setup",
  steps: "Setup steps",
  saved: "Your progress is saved. You can close this page and come back.",
  names: { intro: "What Tidewater does", which: "Which account", signup: "Make an AWS account", details: "A few details", open: "Open the new account", aws: "On AWS",
    confirm: "Check the account", paste: "Check the account", done: "Connected" } as Record<Page, string>,
  back: "Back",
  next: "Next",
  close: "Close",
  copy: "Copy",
  copied: "Copied",
  selectIt: "Select it",
  loading: "where setup stands",
  explain: "Explain with AI",
  newAccount: "Your new account",
  made: MADE,
  intro: {
    can: "What it can do",
    canRows: [
      ["Create buckets, and manage their settings", "Private, encrypted, versions kept. It can also change who may use a bucket, when you agree to it in the console."],
      ["Show sizes, costs and the history of changes", "Numbers and settings that AWS reports about your buckets."],
      ["Change the settings of any bucket in your account", "AWS lets it change who may use a bucket, public access, encryption and clean-up rules (they tell AWS when to remove old files), turn request numbers on or off (AWS charges for them while they’re on), and delete an empty bucket. That covers buckets Tidewater didn’t make. Tidewater itself does this only on buckets it manages: the ones it made, and any you ask it to take over. It shows the price of request numbers before you say yes."],
      ["Delete a bucket, only when it’s empty", "AWS itself refuses to delete a bucket that still has files in it."],
      ["See the names of your roles, users and private networks (VPCs)", "To offer them in a list when you give access to a bucket or add an access point. It can’t change them."],
      ["Read the people and groups in IAM Identity Center, if your account uses it", "Names, email addresses and other contact details, and who is in which group. It can’t change them."],
    ] as readonly Row[],
    cant: "What it can’t do",
    cantRows: [
      ["Open, copy, change or delete your files itself", "AWS blocks it. The rule is written into the role, and you can read it on AWS’s page. But two settings it can change do reach your files: a clean-up rule makes AWS remove old files, and a rule about who may use a bucket can let someone else open or change them."],
      ["Touch the rest of your account", "No servers, no databases, no billing settings. It sees the names of your roles and users, and can read the people and groups in IAM Identity Center. It can’t change any of them."],
      ["See your AWS password", "You type it only on AWS’s page. Tidewater never gets your own sign-in at all."],
    ] as readonly Row[],
    rules: "Show the exact rules",
    madeTitle: "What gets made, and what it costs",
    total: "What AWS will charge a month",
    totalCost: "About $1",
    plus: "Plus AWS’s normal price for the files you store. Tidewater itself is free.",
    undo: "How to undo it",
    undoText: "Everything above is made as one bundle, which AWS calls a stack. Delete the stack named `tidewater-s3` in AWS and the role and the computer’s sign-in are gone.",
    undoMore: "Your buckets and files are never deleted by this. The key stays too, so files locked with it can still be read. Removing Tidewater from this computer doesn’t remove anything in AWS: use **Settings, AWS connection**, which gives you the link.",
  },
  /** A separate account for Tidewater, once it is there. */
  apart: {
    forAccount: "For this AWS account",
    nextOpen: "Next: open the new account",
    title: "Open the new account",
    lead: (name: string) => `Tidewater is set up inside ${name}, so go there first.`,
    onAws: "What to do on AWS",
    steps: (name: string, number: string) => [["Choose the Switch Role button", "AWS’s page is already filled in."], ["Check the top right of the page", `It shows “${name}” or the number ${number}.`]] as const,
    root: "I sign in to AWS with the root email address",
    open: "Open the new account",
    next: "Next: let Tidewater manage Amazon S3",
    main: {
      title: "This isn’t the new account",
      warn: ["Nothing is connected", "The setup was done in another account, probably your main one, not in "],
      text: ["AWS created a stack in that account. Delete the stack named ", " there, then try again."],
      again: (name: string) => `Try again in ${name}`,
      stack: "Open that stack in AWS",
    },
  },
  signup: {
    title: "Make your AWS account",
    lead: "AWS holds your files, so the account has to be yours. Tidewater can’t make it for you, because AWS needs your card and your phone.",
    four: [
      ["Why", "Your files and your bill belong to you, not to Tidewater."],
      ["What to do", "Open AWS’s sign-up page and fill it in. It opens in a new window, because AWS can’t send you back from sign-up. Close it when you’re done. Have your email, a card and your phone ready. It takes about 10 minutes."],
      ["What you’ll see", "AWS asks you to pick a plan. The free plan is fine for trying Tidewater. At the end, choose the **Complete sign up** button."],
      ["What’s next", "Come back here and press Next. AWS can take a few minutes to switch a new account on."],
    ] as readonly Row[],
    open: "Open AWS sign-up",
    note: "Write down the email and password you choose. That sign-in is the owner of the account, and you’ll use it in the next step.",
  },
  details: {
    regionOff: "AWS keeps this region off until someone turns it on. If you haven’t used it yet: in AWS, open Account, find AWS Regions and choose the Enable button.",
  },
  aws: {
    fileName: "tidewater-s3-setup.yaml",
    download: "Download the setup file",
  },
  confirm: {
    waitTitle: "Waiting for you to finish on AWS",
    waitLead: "When AWS says CREATE_COMPLETE, open its Outputs tab and open the link called FinishInTidewater. It brings you back to this page.",
  },
  /** The first tab (still on "Confirm on AWS") once AWS has brought the person back in the other one: these words only, as
   *  a button here would act on a step that the other tab has. */
  firstTab: {
    title: "You’re back from AWS",
    lead: "Carry on in the window AWS opened. You can close this one.",
    closed: "If you already closed it, refresh this page.",
  },
  paste: {
    /** Why the person is here with no value, when AWS's link brought them (tool_steps/api.py, the end of the address). */
    why: {
      "signed-out": "**Almost there.** You had to sign in first, so the value in AWS’s link was not kept. Go back to the stack’s **Outputs** tab in AWS and open **FinishInTidewater** again, or paste the value here.",
      old: "**That link doesn’t match your newest setup file,** so its value was not used. Its stack was most likely made from an earlier one. In AWS, delete that stack, unless another computer uses it. Then press Back here and download the setup file again, and upload that one.",
      unusable: "**The value in AWS’s link could not be used.** Copy it from the stack’s **Outputs** tab in AWS, from the row **TidewaterConnection**, and paste it here.",
    } as Record<string, string>,
    title: "Paste the value from AWS",
    label: "TidewaterConnection",
    test: "Test the connection",
    empty: "Paste the value from AWS first.",
    key: "That looks like an access key, so we cleared it. Tidewater never needs one.",
    wrong: "That isn’t the value from AWS. It starts with tidewater-connect. Copy it again from the Outputs tab.",
  },
  done: {
    title: "AWS is connected",
    lead: "Tidewater just tested it. Here is what it found.",
    checks: [
      ["This computer signed in by itself", "Without your password, and without you."],
      ["It can see your buckets", "There are none yet."],
      ["It was refused when it tried to open a file", "That’s the proof that your files stay yours."],
    ] as readonly Row[],
    account: "Account",
    as: "Signed in as",
    asText: "`tidewater-buckets`, the limited role. Not as you.",
    region: "Buckets go in",
    undo: "To undo",
    undoText: "Settings, AWS connection",   // that page names the stack
    go: "Continue",
    other: "Use a different account",
    failTitle: "This computer couldn’t sign in",
    /** The tool's sentence for a sign-in AWS refused: the page above is for that, and for a test with no readable reason. Any
     *  other reason is shown in the tool's own words. */
    signInRefused: "AWS answered, but it didn’t accept this computer.",
    again: "Test again",
    exact: "Show AWS’s exact answer",
  },
} as const;

/** The pages with "Explain with AI". */
export type Explained = Exclude<Page, "open" | "details" | "aws">;
/** Explain with AI, per page: where I am, what the page says, what I'd like explained. */
const EX: Record<Explained, readonly [string, string, string]> = {
  intro: ["a page that lists what Tidewater will do in my AWS account, before I connect it", "It says Tidewater gets a limited role that can make S3 buckets and change their settings, but AWS refuses it when it tries to open, copy, change or delete files itself. Two settings it can change still reach my files: a clean-up rule makes AWS remove old files, and a rule about who may use a bucket can let someone else open or change them. It can also see the names of the roles, users and private networks (VPCs) in the account, and can’t change them. If the account uses IAM Identity Center, it can also read the people and groups there, with names, email addresses and other contact details, and can’t change them. AWS lets the role change the settings of any bucket in the account, not only the ones Tidewater made: who may use it, public access, encryption, clean-up rules that tell AWS when to remove old files, and request numbers (counts of requests and errors, which AWS charges for while they are on). It can also delete any bucket that is empty. Tidewater says that it does this only on buckets it manages, which are the ones it made and any I ask it to take over, and that it shows the price of request numbers before I say yes. That limit is Tidewater’s own; AWS does not enforce it. It makes three things: a role called tidewater-buckets, a way for my computer to sign in by itself (IAM Roles Anywhere), and an encryption key (about $1 a month). Everything is made as one CloudFormation stack named {stack}, and deleting that stack undoes it.", "what each of those three things is, how a role can be blocked from reading files, and what questions I should ask before trusting a tool like this"],
  which: ["choosing which AWS account Tidewater should use", "The choices are: an account I already have, a new account kept apart from my others (made under my main account), or making my first AWS account.", "what an AWS account is, why someone would keep buckets in a separate account, and how to pick"],
  signup: ["making my first AWS account", "The page sends me to AWS’s sign-up, which asks for an email, a card, a phone number and a choice between a free and a paid plan.", "what each sign-up step is for, what the free plan covers, and how to avoid surprise charges"],
  confirm: ["back in Tidewater after AWS finished", "It shows the number of the AWS account the setup file was used in, and asks “Is this the AWS account you want to use?” before it tests the connection.", "where to find my AWS account number, and what testing the connection does"],
  paste: ["pasting a value from AWS into Tidewater", "It asks for a value called TidewaterConnection from the stack’s Outputs tab, and for the AWS account number if I didn’t give it earlier. The page says the value isn’t a password.", "what kind of value this is, where the Outputs tab is, and why it’s safe to paste"],
  done: ["looking at the result of the connection test", "It says my computer signed in by itself, can see my buckets, and was refused when it tried to open a file. It says it is signed in as the role tidewater-buckets, not as me.", "what each of those three checks proves, and what “signed in as a role” means"],
};

/** The text to paste into an AI assistant for one page. Only fixed words and the stack's name. */
export function explainText(page: Explained, stack: string = STACK): string {
  const [where, said, ask] = EX[page];
  return `I’m setting up Tidewater for Amazon S3. It’s a tool that I run on my own computer to make and manage Amazon S3 buckets, and I use it in a browser. You may not know it, so go by what I tell you here.

Where I am: ${where}.

What the page says: ${said.replaceAll("{stack}", stack)}

Please explain: ${ask}.

Keep it short and in plain words, as if I’m new to AWS. If something on the page sounds risky or unusual, say so. Never ask me for passwords, sign-in codes, access keys or account numbers.`;
}

/** A part of a help dialog: a line, a muted line, a small heading, a line in medium weight, a box of exact text, a box with Copy,
 *  or ticked rows, each a line with a line under it. */
export type Part = readonly ["p" | "muted" | "h2" | "b" | "pre" | "copy", string] | readonly ["rows", readonly Row[]];
/** A help dialog: its title, and its parts in groups. */
export interface Help { title: string; body: readonly (readonly Part[])[] }
/** The console's words where the tool sends none. */
export const OWN = {
  /** A failed test: the heading when the tool sends a reason and no heading, and the line above "Test again". */
  testFailed: "The connection test didn’t pass",
  notConnected: "Nothing is connected until the test passes.",
  /** The headings of a test that could not be tried yet, by its place among the three. */
  notTried: ["This computer’s own sign-in", "Seeing your buckets", "Trying to open a file"] as readonly string[],
} as const;

/** The help dialogs with fixed words. */
export type HelpKey = "rules";

/** "The exact rules": what the role in the setup file may do. */
export const HELP: Record<HelpKey, Help> = {
  rules: { title: "The exact rules", body: [
    [["p", "These are in the role, where AWS enforces them. Tidewater can’t change its own role."]],
    [["h2", "Always refused"], ["pre", "s3:GetObject*      open or copy a file\ns3:PutObject*      add or change a file\ns3:DeleteObject*   delete a file\ns3:PutBucketAcl    old-style public access\ns3:DeleteBucketPolicy"],
      ["p", "This stops the role itself. Two rights listed further down still reach your files: a clean-up rule makes AWS remove old files (s3:PutLifecycleConfiguration), and a rule about who may use a bucket can let someone else open or change them (s3:PutBucketPolicy)."]],
    [["h2", "It can also see"], ["p", "The names of the roles, users and private networks (VPCs) in the account, to offer them in a list when you give access to a bucket or add an access point. These three rules let Tidewater read the lists, and AWS’s lists include some basic details of each (such as a role’s trust settings or a network’s address range). Tidewater uses only the names, with the ARN or id that goes with each, keeps them in memory only, and can’t change a role, a user or a network with them."],
      ["pre", "iam:ListRoles      the names of the roles\niam:ListUsers      the names of the users\nec2:DescribeVpcs   the names and ids of the private networks"]],
    [["p", "The people and groups in IAM Identity Center, if your account uses it, and who is in which group. For each person AWS gives the whole entry: the name, email addresses and other contact details, such as phone numbers and postal addresses, where they are filled in. AWS can’t limit this to names. The role has this right from the start, but Tidewater asks only when the Owner list is on. It can’t change a person or a group with it."],
      ["pre", "sso:ListInstances                    finds Identity Center\nidentitystore:ListUsers              the people\nidentitystore:ListGroups             the groups\nidentitystore:ListGroupMemberships   who is in which group"]],
    [["h2", "It can change the settings of any bucket"], ["p", "The role may do what is listed here on any bucket in this account, not only the ones Tidewater manages. The same goes for a bucket’s versions, access logs, notifications, copies to another bucket, object lock and tags. One kind is narrower: on S3 Express One Zone buckets, AWS holds the role to the ones with Tidewater’s tag."],
      ["pre", "s3:PutBucketPolicy             who may use a bucket\ns3:PutBucketPublicAccessBlock  public access\ns3:PutEncryptionConfiguration  encryption\ns3:PutLifecycleConfiguration   clean-up rules: when AWS removes old files\ns3:PutMetricsConfiguration     request numbers on or off\ns3:DeleteBucket                delete a bucket, only when it’s empty"],
      ["p", "Tidewater itself does these only on buckets it manages: the ones it made, and any you ask it to take over. It knows them by their ManagedBy tag. That limit is in Tidewater, not in the role, so AWS doesn’t enforce it."],
      ["p", "Request numbers count the requests and errors of a bucket. AWS charges for them for as long as they are on. Tidewater shows the price before you say yes."]],
    [["h2", "The one exception"], ["p", "Tidewater reads its own reports, such as the access log and the storage report, from the log bucket it makes. Those are records about your buckets, not your files."]],
    [["muted", "The full list is in the template, which AWS shows under View template before you create anything."]],
  ] },
};

/** The dialog with the text for an AI assistant. */
export const explainHelp = (page: Explained, stack: string = STACK): Help => ({ title: C.explain, body: [
  [["p", "Copy this and paste it into any AI assistant. It says which page you’re on and asks for a plain explanation. Tidewater sends nothing itself."]],
  [["copy", explainText(page, stack)]],
  [["muted", "Assistants can be wrong. If one disagrees with this page, go by this page."]],
] });

/** The dialog with AWS's own answer, word for word. */
export const exactHelp = (answer: string): Help => ({ title: "AWS’s exact answer", body: [[["pre", answer]]] });
