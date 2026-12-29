// The words of every page with steps to do in AWS, in the setup and in Settings. One place for each sentence.

/** The words, by step. */
export const A = {
  button: { "create-stack": "Open CloudFormation in AWS", stacks: "Open CloudFormation in AWS", budgets: "Open Budgets in AWS" },
  /** The blue line, always first. */
  account: { use: "Use this AWS account", shows: "AWS shows the number at the top right.",    any: "The one you want Tidewater to manage", anyShows: "AWS shows its number at the top right.", main: "Your main AWS account", admin: "Sign in there as an administrator." },
  shows: { "create-stack": "AWS then shows its page “Create stack”.", stacks: "AWS then shows its list of stacks.", budgets: "AWS then shows its page about costs. Choose Budgets in the menu there." },
  /** The sign-in page and the number are known: one button. */
  both: { title: { "create-stack": "Open this account in AWS", stacks: "Open the list of stacks in AWS", budgets: "Open this account in AWS" }, role: "If AWS asks for a role, choose an administrator role. " },
  notShown: { title: "AWS doesn’t show that page?", text: ["The button above works only for accounts on your AWS sign-in page. Sign in to account ", " the way you normally do. Then use this button."] },
  /** Only the sign-in page: the account is chosen there, then AWS's page. */
  portal: { title: "Choose the account, then an administrator role", known: "Choose this account, then an administrator role", open: "Open your AWS sign-in page",
    line: "AWS opens the account in a new tab. When you see it, close that tab and go on with step 2. Not in the list? Sign in to that account the way you normally do.",
    then: "Open CloudFormation in that account", budgets: "Open Budgets in that account" },
  /** Only the number. */
  signIn: "If AWS asks you to sign in, sign in to this account. ",
  none: { title: "Open AWS in the account you want Tidewater to manage", signIn: "If AWS asks you to sign in, sign in to that account. " },
  another: "Another account? Sign out of AWS, then use this button again.",
  /** Why each step is there, where a tool's own setup file makes its stack for the first time. Not for a stack that is updated, nor for one that makes no role. */
  why: { upload: "The file lists exactly what Tidewater may do. You can read it before you upload it.", name: "Tidewater finds its setup by this name later.",
    tick: "AWS asks this because the file creates a role. Tidewater uses that role to work in this account.", submit: "This is when AWS creates the role.", end: "It tells Tidewater that AWS is done, and connects the tool." },
  upload: { title: "On the page “Create stack”, upload the setup file", line: "First check the account number at the top right. Then choose “Upload a template file”, pick the file you download here, then the Next button." },
  saved: "Saved to your Downloads folder.",
  name: { title: "On the page “Specify stack details”, check the stack name", line: "“Stack name” must be the name below. If the box is empty, paste it there.", rest: "Leave the rest as it is. Then choose the Next button." },
  tick: ["On the page “Configure stack options”, tick the box that starts “I acknowledge”", "It’s at the bottom. Then choose the Next button."],
  noTick: ["On the page “Configure stack options”, change nothing", "Choose the Next button at the bottom."],
  submit: ["On the page “Review and create”, choose the Submit button", "The Submit button is at the bottom."],
  end: { title: "On the page of your stack, open the tab Outputs", line: (row: string, wait: string) => `AWS opens this page after you choose the Submit button. Wait ${wait}, until it says CREATE_COMPLETE. Then open the link in the row ${row}. This window then shows the next step by itself.` },
  /** A tool whose stack has no link back. */
  here: ["On the page of your stack, wait until it says CREATE_COMPLETE", "It takes about 2 minutes. Then come back here and go on."],
  closed: ["Closed that page?", (region: string, stack: string) => `In AWS, open CloudFormation. At the top right, choose the region ${region}. Then choose the stack ${stack} in the list.`],
  /** A new file for a stack that is there. */
  update: { pick: ["Choose the stack ", ", then the Update button"], replace: "Choose “Replace existing template”, then upload the new setup file", replaceLine: "Choose “Upload a template file”, pick the file you download here, then the Next button.",
    next: ["On the next pages, change nothing", "Tick the box that starts “I acknowledge”, then choose the Submit button."], end: "Open the tab Outputs", endLine: (row: string) => `Wait until it says UPDATE_COMPLETE. Then open the link in the row ${row}. You’re back here.` },
  look: { choose: ["Choose the stack ", ""] },
  remove: ["Choose the Delete button, then confirm it", "It’s gone when it is no longer in the list."],
  /** Pages about the person's main account, not the one Tidewater manages. */
  main: { portal: "Choose your main AWS account, then an administrator role", none: "Open AWS in your main account" },
} as const;
