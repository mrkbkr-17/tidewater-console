// The words of "Which AWS account should Tidewater manage?".
/** The words, by step of the page. */
export const N = {
  title: "Which AWS account should Tidewater manage?",
  lead: ["Tidewater works in one AWS account. These pages call it the Tidewater AWS account", ", and all your tools use it. Choose which account that should be. You need to be an administrator of that account, because the next steps are done in AWS."],
  leadAgain: ", and all your tools use it. Type its 12-digit number below. Each step on AWS then shows this number, so you can check that you’re in the right account.",
  ways: { have: ["An account I already have", "You give its 12-digit number. Nothing changes in AWS."],
    new: ["A new account, only for Tidewater", "Made inside your main AWS account. It keeps Tidewater apart from your other work. About 10 minutes."],
    none: ["I don’t have AWS yet", "You sign up with AWS first. It needs your card and your phone. About 10 minutes."] },
  cards: { have: ["Find the number in AWS", "Every AWS account has a 12-digit number. AWS shows it once you’re signed in. You copy it there and paste it here. It takes about a minute."],
    new: ["Make a new account for Tidewater", "The new account is made inside your main AWS account. It starts empty, so Tidewater can’t touch your other work. It costs nothing by itself, and you can close it later."],
    none: ["Sign up for AWS first", "AWS asks for your card and your phone, so only you can do this. It takes about 10 minutes. The free plan is fine for trying Tidewater."] },
  signIn: { title: "Sign in to AWS", line: "Use the account that holds what you want to see in Tidewater, such as your buckets, servers or costs. If you have only one AWS account, it’s that one.",
    open: "Open AWS", opens: "AWS opens in its own window.", way: "Sign in the way you normally do.",
    list: ["Does your sign-in page show a list of AWS accounts?", "That page is the AWS access portal. You don’t need to open an account there. Find the account you want Tidewater to manage. Its 12-digit number is under its name. Copy it, skip step 2, and go on with step 3."],
    see: "AWS’s start page, “Console Home”. Or, on the AWS access portal, your list of accounts." },
  copy: { title: "Copy the account number", line: "AWS keeps it in the menu under your name.", lines: ["At the top right of AWS’s page, choose your account name. A small menu opens.", "Find “Account ID” in that menu.", "Choose the copy button beside the number."], see: "“Account ID” with 12 digits, such as 4444-5555-6666." },
  paste: { title: "Come back here and paste the number", why: "Tidewater uses it to open the right account and to check that you’re in it.", line: "Tidewater saves it and shows it on every later step on AWS, so you can always check that you’re in the right account.", label: "Number of the Tidewater AWS account", help: "Spaces and hyphens are fine.", taken: "Taken from the address below. Check it, then choose Next." },
  region: { title: "Choose a region", line: "A region is one of AWS’s locations. Tidewater makes new things there, such as buckets, and its buttons open AWS in that region. All your tools use it. If you’re not sure, keep this one.", label: "Region", off: "turn it on in AWS first" },
  address: { title: "Add the address you use to sign in to AWS", optional: "optional", line: "With it, Tidewater’s buttons can open AWS in the right account. Tidewater never asks for your AWS password.", label: "Address", help: "Paste it from your browser’s address bar or from a bookmark. Not sure? Leave it empty." },
  make: { title: "Make the account", line: "Tidewater shows you each step on AWS. It takes about 10 minutes, and you need to be signed in to your main AWS account.", button: "Make a new account", see: "The new account in AWS’s list of accounts, with its 12-digit number." },
  signUp: { title: "Sign up", open: "Open AWS sign-up", opens: "AWS opens in its own window.", lines: ["Follow AWS’s pages to the end.", "When AWS asks for a plan, the free plan is enough."], see: "AWS’s start page, “Console Home”." },
  nothing: "This changes nothing in AWS. ", undo: "You can change the number until Tidewater manages your first tool.",
  company: "If this is your company’s main account, AWS advises keeping work out of it. A new account, only for Tidewater, is the other choice above.",
  save: "Save the number",
};

/** What is wrong with a typed account number, or "". */
export function numberWrong(typed: string): string {
  const d = typed.replace(/[\s-]/g, "");
  return !d ? "Fill in the 12 digits of the account number." : /\D/.test(d) ? "An AWS account number has only digits." : d.length !== 12 ? `An AWS account number has 12 digits. This one has ${d.length}.` : "";
}

/** What is said about the typed sign-in address, by its kind. */
export const ADDRESS = {
  bad: "This isn’t an AWS sign-in address. Tidewater accepts only AWS’s own: they end in awsapps.com/start, app.aws, portal.amazonaws.com or signin.aws.amazon.com. Do you sign in through your company’s own page? Then leave this box empty.",
  portal: ["Your AWS sign-in page. AWS calls it the access portal.", " The “Open … in AWS” buttons will open this page with the right account already chosen."],
  account: ["The sign-in page of account ", ".", " When a step needs that account and you are signed out, Tidewater’s button opens this page with the number filled in."],
  named: [(name: string) => `The sign-in page of one AWS account, by its name “${name}”.`, " The address doesn’t carry the account number, so Tidewater can’t tell which account it is. The buttons open AWS as you’re signed in, and each step shows the number to check."],
  general: ["AWS’s general sign-in page.", " It’s the same for everyone, so it can’t choose an account. The buttons open AWS as you’re signed in, and each step shows the number to check."],
} as const;
