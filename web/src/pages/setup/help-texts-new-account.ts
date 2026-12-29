import type { HelpPart } from "./help-texts";

// The words behind "?" and the star on the pages of a new AWS account. As in
// help-texts.ts every prompt is a fixed text: no name, address or number of the person's can get into one.

/** The parts of the help, by key. */
export const NEW_ACCOUNT_PARTS = {
  "nup": {
    "title": "Upload the file in your main account",
    "steps": [
      "Sign in to your main AWS account as an administrator. Check the name at the top right.",
      "Under “Specify template”, choose “Upload a template file”, then the “Choose file” button.",
      "Pick tidewater-new-account.yaml from your Downloads folder, then choose the Next button."
    ],
    "see": "A page called “Specify stack details”.",
    "different": "Only one AWS account so far? Then that is your main account. Open AWS Organizations first and choose the “Create an organization” button. It’s free.",
    "drawing": [
      "top",
      "Your main account"
    ]
  },
  "nsub": {
    "title": "Create the account",
    "steps": [
      "On “Specify stack details”, change nothing. Choose the Next button.",
      "On “Configure stack options”, change nothing. Scroll down and choose the Next button.",
      "On “Review and create”, scroll down and choose the Submit button."
    ],
    "see": "The stack tidewater-new-account with the status CREATE_IN_PROGRESS.",
    "different": "If it fails, open the Events tab and read the first red line. “Email already used”: go back to the page about the email address and use another one. “Account limit”: ask AWS for more accounts in Service Quotas.",
    "drawing": null
  },
  "nout": {
    "title": "Come back to Tidewater",
    "steps": [
      "Wait until the status is CREATE_COMPLETE. A new account usually takes a few minutes.",
      "Choose the Outputs tab.",
      "In the row BackToTidewater, open the link."
    ],
    "see": "Tidewater opens and shows the new account’s number.",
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
  "nsw": {
    "title": "Switch to the new account",
    "steps": [
      "Choose “Open the new account” in Tidewater. AWS opens its “Switch Role” page, with the account number and the role filled in.",
      "Choose the “Switch Role” button.",
      "Look at the top right of AWS’s page."
    ],
    "see": "The new account’s name or number at the top right.",
    "different": "If the boxes are empty, type the account number that Tidewater shows. The role is OrganizationAccountAccessRole. Access lasts about an hour. After that, open the account again.",
    "drawing": null
  },
  "nroot": {
    "title": "If you use the root email address",
    "steps": [
      "In your main account open IAM Identity Center, then “AWS accounts”.",
      "Tick the new account and choose the “Assign users or groups” button.",
      "Pick yourself, then the permission set AdministratorAccess. Choose the Submit button.",
      "Open your AWS sign-in page. The new account is in the list. Open it from there."
    ],
    "see": "The new account in the list on your AWS sign-in page.",
    "different": "No permission set to pick? In IAM Identity Center choose “Permission sets” and create AdministratorAccess first. No IAM Identity Center? Create an administrator user in IAM, sign in with it, and use Switch Role.",
    "drawing": null
  }
} as const satisfies Record<string, HelpPart>;

/** By page, as PAGES in help-texts.ts. */
export const NEW_ACCOUNT_PAGES = {
  "new-account": {
    "task": "Create the new account in AWS",
    "parts": [
      "nup",
      "nsub",
      "nout"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Create the new account in AWS.\n\nMy goals, in this order:\n1. upload the file tidewater-new-account.yaml in the main account of my AWS organization, on the CloudFormation page “Create stack”. First help me check that I’m in the main account and that it has an organization\n2. create the stack “tidewater-new-account” without changing anything. It makes one new, empty AWS account. If it fails, help me read the Events tab\n3. wait for CREATE_COMPLETE, open the Outputs tab and open the link in the row BackToTidewater.\n\nThe steps I was given:\n1. Sign in to your main AWS account as an administrator. Check the name at the top right.\n2. Under “Specify template”, choose “Upload a template file”, then the “Choose file” button.\n3. Pick tidewater-new-account.yaml from your Downloads folder, then choose the Next button.\n4. On “Specify stack details”, change nothing. Choose the Next button.\n5. On “Configure stack options”, change nothing. Scroll down and choose the Next button.\n6. On “Review and create”, scroll down and choose the Submit button.\n7. Wait until the status is CREATE_COMPLETE. A new account usually takes a few minutes.\n8. Choose the Outputs tab.\n9. In the row BackToTidewater, open the link.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  },
  "open-account": {
    "task": "Open the new account",
    "parts": [
      "nsw",
      "nroot"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Open the new account.\n\nMy goals, in this order:\n1. switch from my main AWS account to a new member account with AWS’s “Switch Role” page. The role is called OrganizationAccountAccessRole\n2. give my own user in IAM Identity Center the permission set AdministratorAccess in the new account, because AWS doesn’t let the root user switch roles.\n\nThe steps I was given:\n1. Choose “Open the new account” in Tidewater. AWS opens its “Switch Role” page, with the account number and the role filled in.\n2. Choose the “Switch Role” button.\n3. Look at the top right of AWS’s page.\n4. In your main account open IAM Identity Center, then “AWS accounts”.\n5. Tick the new account and choose the “Assign users or groups” button.\n6. Pick yourself, then the permission set AdministratorAccess. Choose the Submit button.\n7. Open your AWS sign-in page. The new account is in the list. Open it from there.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  },
  "main-account": {
    "task": "Delete the stack in the other account",
    "parts": [
      "del"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Delete the stack in the other account.\n\nMy goal: delete the CloudFormation stack called “tidewater-s3” in the wrong account, and check with me first that I’m in the right account and region.\n\nThe steps I was given:\n1. Open that account in AWS, then open CloudFormation.\n2. Check the region at the top right. It must be the one you chose in Tidewater.\n3. Tick the stack called tidewater-s3. Check the account number once more.\n4. Choose the Delete button, then confirm.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  }
} as const;
