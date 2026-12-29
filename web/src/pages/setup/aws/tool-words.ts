// The words that every list of steps on AWS inside the tools shares.

/** The words, by whose account it is. */
export const TW = {
  managed: { use: "Use this AWS account", none: "The one Tidewater manages" },
  /** The main account. known: AWS's sign-in file names an account, which is usually the main one. */
  main: { use: "Use your main AWS account", known: "Your AWS sign-in is in this account, so it’s usually the main one.",
    not: ["This step doesn’t work in ", ", the account Tidewater manages."], none: "The one that pays for your other accounts. If you have only one, use that one." },
  signIn: { known: "Your AWS sign-in is in this account.", none: "The one your AWS sign-in is in", usually: "Usually your main AWS account." },
  role: { asks: "AWS asks which role to use. Choose one that may manage billing.", other: "If AWS asks you to sign in, sign in to your main account. Use a role that may manage billing." },
  portal: "AWS opens the account. When you see it, go on with the next step. Is the account not in AWS’s list? Sign in to it the way you normally do.",
  denied: {
    title: "AWS says “Access denied”?", first: "With “IAM user access not activated”",
    why: "This account doesn’t let anyone but its root user open the billing pages yet. The root user can change that, once. Then people whose role may manage billing can open them.",
    steps: [["Sign in to AWS as the root user of this account", "With the email address and password the account was made with. The page you need is called Account."],
      ["Find “IAM user and role access to Billing information”, then choose the Edit button"], ["Tick “Activate IAM access”, then choose the Update button"], ["Sign in with your own role again", "Then go on with step 1 of this page."]],
    open: "Open the Account page in AWS", other: "With another message",
    otherLine: "Your role may not manage billing, or this isn’t your main account. Check the number at the top right in AWS, or ask the person who manages your main account.",
  },
} as const;

/** What the star copies: fixed words only, the task and the steps' titles as they are in the code. */
export const promptOf = (task: string, goal: string, steps: readonly string[]) => `I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.

What I’m doing now: ${task}.

My goal: ${goal}.

The steps I was given:
${steps.map((s, n) => `${n + 1}. ${s}`).join("\n")}

Please help me like this:
- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.
- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.
- Tell me before any step that costs money, deletes something or changes who can sign in.
- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out.`;
