import type { Budget } from "./state";

// The words of the monthly budget.

/** The box for a budget that can't be read, the same on both pages: its title, and the tool's own sentence as it comes. */
export const cantRead = (d: Pick<Budget, "look_problem">) => ({ title: B.cantRead, text: d.look_problem });

/** The words, by page. */
export const B = {
  cantRead: "Tidewater can’t read the budget",
  /** The two boxes: the question, and the line under it. */
  fields: {
    amount: ["Your monthly budget, in US dollars", "For everything in the AWS account, not only Tidewater. A budget doesn’t stop the spending."],
    emails: ["Who gets the warnings", "An address of someone who can sign in to this AWS account. AWS asks them to confirm it."],
  },
  form: { points: "AWS sends an email at 50%, 80% and 100% of the amount.", next: "Next: create it on AWS" },
  /** Once it is on: the three buttons, and what to do on AWS for each. */
  manage: {
    change: "Change the amount", mail: "I don’t get the emails", off: "Turn it off", todo: (what: string) => `${what}: what to do on AWS`,
    steps: { choose: "Choose tidewater-budget, then the Edit button", type: ["Type the new amount", "Choose the Next button on each page, then the Save button."], back: "Come back here" },
    /** Only without Ledger: nobody here can see AWS's budget. */
    same: ["Type the same amount here", "Tidewater can’t see the change in AWS."], newAmount: "New amount, in US dollars", save: "Save", gone: "I deleted it",
  },
  amount: {
    wrong: "Type an amount above zero, such as 50.",
  },
  who: {
    none: "Type at least one email address.",
    wrong: (typed: string) => `“${typed}” isn’t a full email address.`,
    tooMany: (n: number) => `That is ${n} addresses. AWS allows 10.`,
  },
  aws: {
    title: "Create the budget on AWS",
    lead: "Nothing is created until you choose the Submit button.",
    note: (stack: string) => `To undo it, delete the stack named ${stack} in AWS.`,
    next: "Next: confirm the email address",
    download: "Download the budget file",
    again: "Download the budget file again",
  },
  missing: {
    title: "Tidewater can’t find the budget",
    box: (account: string) => (account ? `It isn’t in account ${account}` : "It isn’t in this account"),
    line: "You may have been in another account on AWS. A new budget can also take a minute to show.",
    check: "Check again",
    create: "Create it again",
  },
  confirm: {
    on: "The budget is on",
    onLine: (amount: string) => `${amount} a month, for this AWS account:`,
    onPlain: (amount: string) => `${amount} a month, for this AWS account.`,   // the number is not known
    title: "Confirm the email address",
    lead: "AWS sends no warnings until this is done.",
    label: "What to do",
    budgets: "Open Budgets in AWS",
    open: "Open the email from AWS",
    goes: (to: string) => `It goes to ${to}, from an address that ends in @aws.com.`,
    choose: "Open the link in it within 12 hours", why: "AWS wants to be sure the address is yours before it sends warnings.",
    signIn: "AWS opens. If it asks, sign in to this account.",
    only: "Only someone signed in to this account can confirm.",
    late: ["No email, or older than 12 hours?", "Look in your spam folder first. Then open Budgets in AWS, choose the budget, and choose “Resend verification” beside the address."],
    done: "Open Tidewater",
    ready: "Done",   // back to Settings, Budget, or to the setup's last page
  },
  settings: {
    title: "Monthly budget",
    whole: ["For the whole AWS account ", "."],
    wholePlain: "For the whole AWS account.",   // the number is not known
    of: (amount: string) => `of ${amount} this month`,
    month: "a month",
    noSpent: (amount: string) => `${amount} a month`,   // a budget made minutes ago
    noSpentLine: "AWS hasn’t calculated this month’s spending yet.",
    percent: (n: number) => `${n} percent of the budget`,
    points: "Warnings at", to: "Sent to", read: "Numbers from AWS",
    ago: (minutes: number) => (minutes < 1 ? "Read just now" : minutes === 1 ? "Read 1 minute ago" : `Read ${minutes} minutes ago`),
    over: ["The account is over its budget", "Nothing was stopped. AWS keeps charging for what is running."],
    none: "AWS can email you when this account’s spending grows. It’s free.",
    setUp: "Set up a budget",
    /** Under the box for a budget that can't be read. */
    itself: "AWS sends the warnings itself. They don’t depend on Tidewater.",
  },
  /** On Disconnect from AWS, while there is a budget. */
  stays: "Your budget stays in AWS, and its warnings still work. To remove it, delete the stack tidewater-budget.",
} as const;
