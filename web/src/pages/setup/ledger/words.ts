import { LEDGER_NAME } from "@/lib/ledger";
import { B } from "@/pages/setup/budget/words";

// Every sentence about Ledger in the setup. The pages for the amount and the
// addresses have theirs beside the other words of the budget (setup/budget/words.ts).
/** The words, by page. */
export const L = {
  title: `What do you want from ${LEDGER_NAME}?`,
  lead: "Choose one or both. You can change this later.",
  /** The table under the two. */ columns: { costs: "Costs", budget: "Warnings" },
  costs: {
    title: "See your costs, about $1.50 a month", text: "It reads what this AWS account spends. It can’t change anything.",
    list: [
      ["This month.", "What you’ve spent so far, and AWS’s estimate for the whole month."],
      ["Where it goes.", "By AWS service, project and owner. Projects and owners come from your tags, once you’ve turned those on for billing in AWS."],
      ["What changed.", "What costs more or less than in the same days of last month."],
      ["What sits idle.", "What you pay for but don’t use. AWS checks this for free. Off until you turn it on in Settings."],
      ["Price.", "AWS charges 1 cent for each question about costs. Tidewater asks about five a day. It stops at $3 a month, and you can change that limit."]],
  },
  budget: {
    title: "Get budget warnings, free", text: "AWS emails you when spending gets close to an amount you choose.",
    list: [
      ["Makes one budget in your AWS account.", "For the amount you choose. You confirm it on AWS."],
      ["AWS sends the emails.", "At 50%, 80% and 100% of the amount, to the addresses you give."],
      ["Shows the budget here.", "The amount, what’s been spent, and who gets the emails."],
      ["Price.", "Free. With only this one chosen, Tidewater reads the budget and the spending AWS keeps with it. It reads nothing else about your costs."]],
  },
  never: `What ${LEDGER_NAME} never does`,
  nevers: [
    ["Stop, delete, buy or change what you run in AWS", ""],
    ["Stop the spending", "A budget only warns. AWS keeps running, and charging for, what is on."],
    ["See inside your servers, buckets or databases", "It reads the bill, and the bill names the AWS service. With “What sits idle” on, AWS also names each idle thing, such as one server. What’s on it stays unread."],
    ["Read another AWS account", "Only the one you connect. The bill of a main account also holds the accounts under it."]],
  late: "AWS’s numbers are a day or two behind.",
  aws: "The list above is what Tidewater does. In AWS, the permissions reach a little further.",
  awsCosts: "With costs: it could read every amount on this account’s bill, for as far back as AWS keeps it. AWS has no narrower permission. It could also read AWS’s list of idle things, by name, even when “What sits idle” is off.",
  awsBudget: "With budget warnings: it could read every budget whose name starts with tidewater-.",
  region: `This is for ${LEDGER_NAME}. AWS keeps the setup in one region. The costs are for every region.`,
  /** Under the two, with budget warnings: the words of the budget's own boxes. */
  card: { amount: B.fields.amount, who: B.fields.emails },
  /** On "Check your choices". amount: "$50", or "" when it isn't known. */
  get: (costs: boolean, budget: boolean, amount: string) => {
    const warns = "budget warnings" + (amount && ` at ${amount} a month`);
    return costs && budget ? `Your costs, and ${warns}.` : costs ? "Your costs." : `B${warns.slice(1)}.`;
  },
  undo: (budget: boolean) => `To undo it, delete the stack named tidewater-ledger in AWS.${budget ? " That deletes the budget too." : ""} Nothing else in your account changes.`,
  /** On the last page. */
  on: { costs: "It reads the costs of this AWS account:", budget: "It shows the budget of this AWS account:" },
  explorer: { title: `No costs in ${LEDGER_NAME} yet?`, text: "AWS shows costs only after someone has opened Cost Explorer once in this account. After that, the first numbers take about a day.", button: "Open Cost Explorer in AWS" },
  /** Ledger, Budgets: what to do on AWS. */
  tab: {
    whole: "The budget in AWS",   // not "The budget": the tab has each project's own budget under it
    ...B.manage, check: "Check again",
  },
} as const;
