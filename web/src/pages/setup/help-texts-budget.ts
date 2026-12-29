import type { HelpPart, HelpTexts } from "./help-texts";

// The words behind "?" and the star on the pages of the monthly budget. As in help-texts.ts every
// prompt is a fixed text: no account number, address or amount can get into one.

/** The parts of the help, by key. */
export const BUDGET_PARTS = {
  "budget-upload": {
    "title": "Upload the budget file",
    "steps": [
      "Check the account at the top right.",
      "Under “Prerequisite - Prepare template”, keep “Choose an existing template”.",
      "Under “Specify template”, choose “Upload a template file”, then the “Choose file” button.",
      "Pick tidewater-budget.yaml from your Downloads folder, then choose the Next button."
    ],
    "see": "A page called “Specify stack details”.",
    "different": "If AWS shows a list of stacks, choose the “Create stack” button, then “With new resources (standard)”.",
    "drawing": null
  },
  "budget-create": {
    "title": "Create the budget",
    "steps": [
      "On “Specify stack details”, change nothing. Choose the Next button.",
      "On “Configure stack options”, change nothing. Scroll down and choose the Next button.",
      "On “Review and create”, scroll down and choose the Submit button."
    ],
    "see": "The stack tidewater-budget with the status CREATE_IN_PROGRESS.",
    "different": "If AWS says it already exists, this account has the budget already. Go back to Tidewater and choose “Next: confirm the email address”. If it says ROLLBACK or FAILED, open the Events tab. The first red line says why.",
    "drawing": null
  },
  "budget-back": {
    "title": "Come back to Tidewater",
    "steps": [
      "Wait until the status is CREATE_COMPLETE. This usually takes less than a minute.",
      "Choose the Outputs tab.",
      "In the row BackToTidewater, open the link."
    ],
    "see": "Tidewater opens again, and your budget is set up.",
    "different": "If the Outputs tab is empty, wait a little and refresh the page.",
    "drawing": [
      "tabs",
      [
        "Events",
        "Resources",
        "Outputs"
      ],
      "Outputs",
      "BackToTidewater"
    ]
  },
  "budget-confirm": {
    "title": "Confirm the email address",
    "steps": [
      "Open the email from AWS. It comes from an address that ends in @aws.com.",
      "Open the link in it. AWS’s console opens.",
      "Sign in to the AWS account that has the budget, if AWS asks.",
      "To check, open Budgets in AWS and choose tidewater-budget."
    ],
    "see": "The word Active beside the address.",
    "different": "No email? Look in your spam folder. If the address says Pending, choose “Resend verification”. A link works for 12 hours. Someone who can’t sign in to this account can’t confirm: use another address.",
    "drawing": null
  },
  "budget-change": {
    "title": "Change the budget in AWS",
    "steps": [
      "Open console.aws.amazon.com/cost-management and choose Budgets.",
      "Choose tidewater-budget, then the Edit button.",
      "Type the new amount. Choose the Next button on each page.",
      "Choose the Save button.",
      "Come back to Tidewater and type the same amount there."
    ],
    "see": "The new amount in the list of budgets.",
    "different": "If tidewater-budget isn’t in the list, check the account number at the top right.",
    "drawing": [
      "btn",
      "tidewater-budget",
      "Edit"
    ]
  },
  "budget-off": {
    "title": "Turn the budget off",
    "steps": [
      "Open CloudFormation in AWS. Check the account and the region at the top right.",
      "Tick the stack called tidewater-budget.",
      "Choose the Delete button, then confirm.",
      "Come back to Tidewater and choose “I deleted it”."
    ],
    "see": "The status DELETE_IN_PROGRESS. Then the stack leaves the list.",
    "different": "If it isn’t in the list, look in the other regions. Don’t delete any other stack whose name starts with tidewater. Those are Tidewater’s connections.",
    "drawing": null
  }
} as const satisfies Record<string, HelpPart>;

/** By page, as PAGES in help-texts.ts. */
export const BUDGET_PAGES = {
  "budget-make": {
    "task": "Create the budget in AWS",
    "parts": [
      "budget-upload",
      "budget-create",
      "budget-back"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Create the budget in AWS.\n\nMy goals, in this order:\n1. upload the file tidewater-budget.yaml on the CloudFormation page “Create stack” and choose the Next button\n2. create the stack “tidewater-budget” without changing anything. It contains one AWS budget with email warnings and nothing else. If it fails, help me read the Events tab\n3. wait for CREATE_COMPLETE, open the Outputs tab and open the link in the row BackToTidewater.\n\nThe steps I was given:\n1. Check the account at the top right.\n2. Under “Prerequisite - Prepare template”, keep “Choose an existing template”.\n3. Under “Specify template”, choose “Upload a template file”, then the “Choose file” button.\n4. Pick tidewater-budget.yaml from your Downloads folder, then choose the Next button.\n5. On “Specify stack details”, change nothing. Choose the Next button.\n6. On “Configure stack options”, change nothing. Scroll down and choose the Next button.\n7. On “Review and create”, scroll down and choose the Submit button.\n8. Wait until the status is CREATE_COMPLETE. This usually takes less than a minute.\n9. Choose the Outputs tab.\n10. In the row BackToTidewater, open the link.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  },
  "budget-confirm": {
    "task": "Confirm the email address",
    "parts": [
      "budget-confirm"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Confirm the email address.\n\nMy goal: confirm my email address for an AWS budget. The link in the email works for 12 hours, and I have to be signed in to the AWS account that has the budget.\n\nThe steps I was given:\n1. Open the email from AWS. It comes from an address that ends in @aws.com.\n2. Open the link in it. AWS’s console opens.\n3. Sign in to the AWS account that has the budget, if AWS asks.\n4. To check, open Budgets in AWS and choose tidewater-budget.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  },
  "budget-manage": {
    "task": "Change the budget or turn it off",
    "parts": [
      "budget-change",
      "budget-off"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Change the budget or turn it off.\n\nMy goals, in this order:\n1. change the monthly amount of my AWS budget called tidewater-budget\n2. delete the CloudFormation stack called “tidewater-budget”, and nothing else. Every other stack whose name starts with “tidewater” must stay.\n\nThe steps I was given:\n1. Open console.aws.amazon.com/cost-management and choose Budgets.\n2. Choose tidewater-budget, then the Edit button.\n3. Type the new amount. Choose the Next button on each page.\n4. Choose the Save button.\n5. Come back to Tidewater and type the same amount there.\n6. Open CloudFormation in AWS. Check the account and the region at the top right.\n7. Tick the stack called tidewater-budget.\n8. Choose the Delete button, then confirm.\n9. Come back to Tidewater and choose “I deleted it”.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  },
  "budget-off": {
    "task": "Turn the budget off",
    "parts": [
      "budget-off"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Turn the budget off.\n\nMy goal: delete the CloudFormation stack called “tidewater-budget”, and nothing else. Every other stack whose name starts with “tidewater” must stay.\n\nThe steps I was given:\n1. Open CloudFormation in AWS. Check the account and the region at the top right.\n2. Tick the stack called tidewater-budget.\n3. Choose the Delete button, then confirm.\n4. Come back to Tidewater and choose “I deleted it”.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  }
} as const satisfies Record<string, HelpTexts<keyof typeof BUDGET_PARTS>>;
