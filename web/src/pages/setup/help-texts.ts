// The words behind "?" and the star on the AWS sign-in pages. Every prompt is a fixed text:
// nothing a person typed, no number, address or file can get into one, as no code here puts a value in.

import { HELP_HEADS } from "@/components/blocks/help-heads";
import { NEW_ACCOUNT_PAGES, NEW_ACCOUNT_PARTS } from "./help-texts-new-account";
import { TOOL_PAGES, TOOL_PARTS, TOOL_STACKS } from "./help-texts-tools";

/** A simple shape of our own: a button beside a name, a menu with one line marked, or the top right corner of a page. */
export type Drawing = readonly ["btn", string, string] | readonly ["menu", readonly string[], string, string] | readonly ["top", string]
  | readonly ["tabs", readonly string[], string, string] | readonly ["tick", string];

/** One part of the help: what to do on one page of AWS. */
export interface HelpPart {
  title: string; steps: readonly string[];
  /** What you should see, and what to do if it looks different. */
  see: string; different: string;
  drawing: Drawing | null;
}

/** The parts of the help, by key. */
export const PARTS = {
  "acct": {
    "title": "Find your AWS account number",
    "steps": [
      "Open console.aws.amazon.com and sign in.",
      "Choose your name at the top right.",
      "The account number is the 12 digits in the menu that opens. Copy it."
    ],
    "see": "Twelve digits, often written as 4444-5555-6666.",
    "different": "Open IAM in AWS. Its Dashboard shows the number under “AWS account”. If you use several accounts, first open the one Tidewater should manage.",
    "drawing": [
      "top",
      "4444 5555 6666"
    ]
  },
  "portal": {
    "title": "Find your AWS sign-in page",
    "steps": [
      "Open the page where you choose an AWS account. Look in your bookmarks.",
      "Copy its whole address from the top of your browser."
    ],
    "see": "An address that ends in awsapps.com/start, app.aws or portal.amazonaws.com.",
    "different": "Can you open IAM Identity Center in AWS? Its Dashboard has a box called “AWS access portal URLs”. Every address in it works here. If not, ask the person who gave you access.",
    "drawing": null
  },
  "signup": {
    "title": "Create an AWS account",
    "steps": [
      "Open AWS’s sign-up page. Type your email address and a name for the account, then choose the “Verify email address” button.",
      "Type the code from the email, choose the Verify button, then set a password.",
      "Choose a plan. The free plan is fine to start.",
      "Fill in your address and your card. AWS needs a card for the free plan too.",
      "Confirm your phone number with the code AWS sends.",
      "Choose a support plan, then the “Complete sign up” button."
    ],
    "see": "A page that says your account is being activated, then an email from AWS. It can take up to 24 hours.",
    "different": "If AWS offers a Google or GitHub sign-in instead, look for the sign-up that asks for an email address.",
    "drawing": null
  },
  "enable": {
    "title": "Turn on IAM Identity Center",
    "steps": [
      "Open IAM Identity Center in AWS. Its address is console.aws.amazon.com/singlesignon.",
      "Choose the region at the top right. Pick one near you. To change it later, you’d have to delete IAM Identity Center and start again.",
      "If AWS asks for an “Instance configuration”, choose “Single-Region instance”. The multi-Region one costs extra.",
      "Choose the Enable button. If AWS shows “Enable IAM Identity Center with AWS Organizations”, choose the Enable button there too."
    ],
    "see": "The Dashboard of IAM Identity Center, with a “Settings summary”.",
    "different": "If you already see a Dashboard, it’s on. If AWS offers only an “account instance”, stop: that kind can’t sign people in to Tidewater. Ask the person who manages your main AWS account.",
    "drawing": [
      "btn",
      "IAM Identity Center",
      "Enable"
    ]
  },
  "user": {
    "title": "Add yourself as a user",
    "steps": [
      "Open IAM Identity Center in AWS. Its address is console.aws.amazon.com/singlesignon.",
      "In the menu on the left, choose Users, then the “Add user” button.",
      "Type a username, your email address twice, and your first, last and display name. The username can’t be changed later.",
      "Keep “Send an email to this user with password setup instructions”. Choose the Next button twice, then the “Add user” button.",
      "Open the email from AWS and choose “Accept invitation”. Set a password."
    ],
    "see": "Your name in the list of users, and an email from AWS.",
    "different": "No email? Check your spam folder. If your company’s own directory is connected, you can’t add users here. You are probably in the list already.",
    "drawing": [
      "menu",
      [
        "Dashboard",
        "Users",
        "Groups"
      ],
      "Users",
      "Add user"
    ]
  },
  "apps": {
    "title": "Start a new application",
    "steps": [
      "Open IAM Identity Center in AWS. Its address is console.aws.amazon.com/singlesignon.",
      "In the menu on the left, under “Application assignments”, choose Applications.",
      "Choose the “Add application” button."
    ],
    "see": "A page called “Select application type”.",
    "different": "If you see an Enable button, IAM Identity Center isn’t on in this account or region. Change the region at the top right, or open the account where it is on.",
    "drawing": [
      "menu",
      [
        "Groups",
        "AWS accounts",
        "Applications"
      ],
      "Applications",
      "Add application"
    ]
  },
  "type": {
    "title": "Choose the kind of application",
    "steps": [
      "Under “Setup preference”, choose “I have an application I want to set up”.",
      "Under “Application type”, change “OAuth 2.0” to “SAML 2.0”.",
      "Choose the Next button."
    ],
    "see": "A page called “Configure application”.",
    "different": "If SAML 2.0 isn’t offered, you may be in an account instance of IAM Identity Center. Open the account that has the organization instance.",
    "drawing": null
  },
  "name": {
    "title": "Name it",
    "steps": [
      "In “Display name”, replace “Custom SAML 2.0 application” with Tidewater.",
      "You can leave “Description” as it is.",
      "Leave “Application properties” empty."
    ],
    "see": "The name Tidewater on the page “Configure application”.",
    "different": "If the name is already taken, someone may have added Tidewater before. Look in the list of applications first.",
    "drawing": null
  },
  "idc": {
    "title": "Download a file from AWS",
    "steps": [
      "Stay on “Configure application”.",
      "Find the part called “IAM Identity Center metadata”. If AWS shows two tabs there, use “Default (IPv4 only)”.",
      "Under “IAM Identity Center SAML metadata file”, choose the Download button.",
      "You don’t need the certificate."
    ],
    "see": "A new file ending in .xml in your Downloads folder.",
    "different": "If the file opens in a new tab instead, save that page to your computer.",
    "drawing": [
      "btn",
      "IAM Identity Center SAML metadata file",
      "Download"
    ]
  },
  "upload": {
    "title": "Give AWS a file from Tidewater",
    "steps": [
      "On the same page, go down to “Application metadata”.",
      "Choose “Upload application SAML metadata file”.",
      "Choose the “Choose file” button, then tidewater-sign-in.xml in your Downloads folder.",
      "Choose the Submit button."
    ],
    "see": "The page of your new application, called Tidewater.",
    "different": "If AWS only lets you type the values, open Tidewater’s file and copy two of them. “Application ACS URL” is the address after Location=. “Application SAML audience” is the text after entityID=.",
    "drawing": null
  },
  "maps": {
    "title": "Set the five attribute mappings",
    "steps": [
      "On the page of the application Tidewater, choose Actions, then “Edit attribute mappings”.",
      "In the row Subject, which is already there, paste ${user:subject}.",
      "Choose the “Add new attribute mapping” button. Type name on the left and paste ${user:name} on the right.",
      "Do the same for email, for groups and for username.",
      "Choose the “Save changes” button."
    ],
    "see": "Five rows: Subject, name, email, groups and username.",
    "different": "Left that page? Open IAM Identity Center in AWS. In the menu on the left, under “Application assignments”, choose Applications. Choose the tab “Customer managed”, then the name Tidewater. AWS’s guide calls the choice “Edit attribute mapping”.",
    "drawing": null
  },
  "group": {
    "title": "Make the group",
    "steps": [
      "Open IAM Identity Center in AWS. Its address is console.aws.amazon.com/singlesignon.",
      "In the menu on the left, choose Groups, then the “Create group” button.",
      "Type the name Tidewater admins.",
      "Under “Add users to group”, tick your own name.",
      "Choose the “Create group” button.",
      "Already have the group? Choose its name, then the “Add users to group” button. Tick your name and choose the “Add users” button.",
      "Choose the group’s name in the list. Under “General Information”, press the copy button beside “Group ID”."
    ],
    "see": "The group’s page, with your name under its users and a Group ID.",
    "different": "If there is no “Create group” button, your groups come from your company’s directory. Ask for the group there.",
    "drawing": [
      "menu",
      [
        "Dashboard",
        "Users",
        "Groups"
      ],
      "Groups",
      "Create group"
    ]
  },
  "users-group": {
    "title": "Make the group",
    "steps": [
      "Open IAM Identity Center in AWS. Its address is console.aws.amazon.com/singlesignon.",
      "In the menu on the left, choose Groups, then the “Create group” button.",
      "Type the name Tidewater users.",
      "Under “Add users to group”, tick the people. You can also add them later.",
      "Choose the “Create group” button.",
      "Already have the group? Choose its name.",
      "Choose the group’s name in the list. Under “General Information”, press the copy button beside “Group ID”."
    ],
    "see": "The group’s page, with a Group ID.",
    "different": "If there is no “Create group” button, your groups come from your company’s directory. Ask for the group there.",
    "drawing": [
      "menu",
      [
        "Dashboard",
        "Users",
        "Groups"
      ],
      "Groups",
      "Create group"
    ]
  },
  "assign": {
    "title": "Choose who may sign in",
    "steps": [
      "In the menu on the left, under “Application assignments”, choose Applications. Then choose the tab “Customer managed” and the name Tidewater.",
      "Under “Assigned users and groups”, choose the “Assign users and groups” button.",
      "Type Tidewater admins in the search box and pick the group. Do the same for Tidewater users.",
      "Choose the Done button."
    ],
    "see": "Both groups in the application’s list.",
    "different": "If the group isn’t found, it doesn’t exist yet. Go back one page and make it first.",
    "drawing": null
  },
  "assign-admins": {
    "title": "Choose who may sign in",
    "steps": [
      "In the menu on the left, under “Application assignments”, choose Applications. Then choose the tab “Customer managed” and the name Tidewater.",
      "Under “Assigned users and groups”, choose the “Assign users and groups” button.",
      "Type Tidewater admins in the search box and pick the group.",
      "Choose the Done button."
    ],
    "see": "Tidewater admins in the application’s list.",
    "different": "If the group isn’t found, it doesn’t exist yet. Go back one page and make it first.",
    "drawing": null
  },
  "stack": {
    "title": "Upload the setup file",
    "steps": [
      "Check the account number and the region at the top right.",
      "Under “Prerequisite - Prepare template”, keep “Choose an existing template”.",
      "Under “Specify template”, choose “Upload a template file”, then the “Choose file” button.",
      "Pick tidewater-s3-setup.yaml from your Downloads folder, then choose the Next button."
    ],
    "see": "A page called “Specify stack details”.",
    "different": "If AWS shows a list of stacks, choose the “Create stack” button, then “With new resources (standard)”.",
    "drawing": null
  },
  "details": {
    "title": "Check the stack’s name",
    "steps": [
      "Leave the stack name as tidewater-s3.",
      "Leave everything under Parameters as it is.",
      "Choose the Next button."
    ],
    "see": "A page called “Configure stack options”.",
    "different": "If the stack name is empty, type tidewater-s3. If AWS says it already exists, stop and look at that stack first.",
    "drawing": null
  },
  "options": {
    "title": "Allow AWS to create the role",
    "steps": [
      "Scroll down to the end of the page.",
      "Tick the box that starts “I acknowledge”. It lets the file create the role Tidewater works with.",
      "Choose the Next button."
    ],
    "see": "A page called “Review and create”.",
    "different": "The box may be on the next page instead. If AWS says you aren’t allowed to create roles, ask the person who manages your AWS account.",
    "drawing": [
      "tick",
      "I acknowledge that …"
    ]
  },
  "review": {
    "title": "Create it",
    "steps": [
      "Check that the stack is called tidewater-s3.",
      "Scroll down and choose the Submit button. This is where things are created."
    ],
    "see": "The stack tidewater-s3 with the status CREATE_IN_PROGRESS.",
    "different": "If it says ROLLBACK or FAILED, open the Events tab. The first red line says why.",
    "drawing": null
  },
  "outputs": {
    "title": "Come back to Tidewater",
    "steps": [
      "Wait until the status is CREATE_COMPLETE. This takes about 2 minutes.",
      "Choose the Outputs tab.",
      "In the row FinishInTidewater, open the link."
    ],
    "see": "Tidewater opens and tests the connection.",
    "different": "If the Outputs tab is empty, wait a little and refresh the page.",
    "drawing": [
      "tabs",
      [
        "Events",
        "Resources",
        "Outputs"
      ],
      "Outputs",
      "FinishInTidewater"
    ]
  },
  "del": {
    "title": "Delete the stack in the other account",
    "steps": [
      "Open that account in AWS, then open CloudFormation.",
      "Check the region at the top right. It must be the one you chose in Tidewater.",
      "Tick the stack called tidewater-s3. Check the account number once more.",
      "Choose the Delete button, then confirm."
    ],
    "see": "The status DELETE_IN_PROGRESS. Then the stack leaves the list.",
    "different": "If it isn’t in the list, look in the other regions. Don’t delete a stack with another name.",
    "drawing": null
  },
  ...TOOL_PARTS,
  ...NEW_ACCOUNT_PARTS,
} as const satisfies Record<string, HelpPart>;

/** One page's help. */
export interface HelpTexts<Part extends string = keyof typeof PARTS> { task: string; parts: readonly Part[]; prompt: string }

/** By page: what the person is doing there, its parts in order, and the whole prompt. */
export const PAGES = {
  "account": {
    "task": "Find your AWS account number",
    "parts": [
      "acct"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Find your AWS account number.\n\nMy goal: find my own 12-digit AWS account number, so I can type it into Tidewater myself.\n\nThe steps I was given:\n1. Open console.aws.amazon.com and sign in.\n2. Choose your name at the top right.\n3. The account number is the 12 digits in the menu that opens. Copy it.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  },
  "address": {
    "task": "Find your AWS sign-in page",
    "parts": [
      "portal"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Find your AWS sign-in page.\n\nMy goal: find the address of my AWS access portal, the page where I choose an AWS account and a role, so I can type it into Tidewater myself.\n\nThe steps I was given:\n1. Open the page where you choose an AWS account. Look in your bookmarks.\n2. Copy its whole address from the top of your browser.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  },
  "new": {
    "task": "Create an AWS account",
    "parts": [
      "signup"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Create an AWS account.\n\nMy goal: create a new AWS account with the standard sign-up, the one that asks for an email address and an account name. Never ask me for card details, passwords or codes.\n\nThe steps I was given:\n1. Open AWS’s sign-up page. Type your email address and a name for the account, then choose the “Verify email address” button.\n2. Type the code from the email, choose the Verify button, then set a password.\n3. Choose a plan. The free plan is fine to start.\n4. Fill in your address and your card. AWS needs a card for the free plan too.\n5. Confirm your phone number with the code AWS sends.\n6. Choose a support plan, then the “Complete sign up” button.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  },
  "turn-on": {
    "task": "Turn on IAM Identity Center",
    "parts": [
      "enable"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Turn on IAM Identity Center.\n\nMy goal: turn on an organization instance of IAM Identity Center in one region (Single-Region instance). Before I choose the Enable button, help me check whether my account is on AWS’s free plan, because this moves it to a paid plan and ends my free credits.\n\nThe steps I was given:\n1. Open IAM Identity Center in AWS. Its address is console.aws.amazon.com/singlesignon.\n2. Choose the region at the top right. Pick one near you. To change it later, you’d have to delete IAM Identity Center and start again.\n3. If AWS asks for an “Instance configuration”, choose “Single-Region instance”. The multi-Region one costs extra.\n4. Choose the Enable button. If AWS shows “Enable IAM Identity Center with AWS Organizations”, choose the Enable button there too.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  },
  "user": {
    "task": "Add yourself as a user",
    "parts": [
      "user"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Add yourself as a user.\n\nMy goal: add myself as a user in IAM Identity Center and accept the invitation email.\n\nThe steps I was given:\n1. Open IAM Identity Center in AWS. Its address is console.aws.amazon.com/singlesignon.\n2. In the menu on the left, choose Users, then the “Add user” button.\n3. Type a username, your email address twice, and your first, last and display name. The username can’t be changed later.\n4. Keep “Send an email to this user with password setup instructions”. Choose the Next button twice, then the “Add user” button.\n5. Open the email from AWS and choose “Accept invitation”. Set a password.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  },
  "add": {
    "task": "Add Tidewater in AWS",
    "parts": [
      "apps",
      "type",
      "name",
      "idc",
      "upload"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Add Tidewater in AWS.\n\nMy goals, in this order:\n1. open the page where I add a customer managed application in IAM Identity Center\n2. choose “I have an application I want to set up” and “SAML 2.0” on AWS’s page “Select application type”\n3. change the display name to Tidewater for my new SAML 2.0 application\n4. download the IAM Identity Center SAML metadata file from the page “Configure application”. If AWS shows two tabs there, use “Default (IPv4 only)”\n5. upload Tidewater’s own SAML metadata file under “Application metadata” and choose the Submit button.\n\nThe steps I was given:\n1. Open IAM Identity Center in AWS. Its address is console.aws.amazon.com/singlesignon.\n2. In the menu on the left, under “Application assignments”, choose Applications.\n3. Choose the “Add application” button.\n4. Under “Setup preference”, choose “I have an application I want to set up”.\n5. Under “Application type”, change “OAuth 2.0” to “SAML 2.0”.\n6. Choose the Next button.\n7. In “Display name”, replace “Custom SAML 2.0 application” with Tidewater.\n8. You can leave “Description” as it is.\n9. Leave “Application properties” empty.\n10. Stay on “Configure application”.\n11. Find the part called “IAM Identity Center metadata”. If AWS shows two tabs there, use “Default (IPv4 only)”.\n12. Under “IAM Identity Center SAML metadata file”, choose the Download button.\n13. You don’t need the certificate.\n14. On the same page, go down to “Application metadata”.\n15. Choose “Upload application SAML metadata file”.\n16. Choose the “Choose file” button, then tidewater-sign-in.xml in your Downloads folder.\n17. Choose the Submit button.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  },
  "file": {
    "task": "Download a file from AWS",
    "parts": [
      "idc"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Download a file from AWS.\n\nMy goal: download the IAM Identity Center SAML metadata file from the page “Configure application”. If AWS shows two tabs there, use “Default (IPv4 only)”.\n\nThe steps I was given:\n1. Stay on “Configure application”.\n2. Find the part called “IAM Identity Center metadata”. If AWS shows two tabs there, use “Default (IPv4 only)”.\n3. Under “IAM Identity Center SAML metadata file”, choose the Download button.\n4. You don’t need the certificate.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  },
  "maps": {
    "task": "Set the five attribute mappings",
    "parts": [
      "maps"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Set the five attribute mappings.\n\nMy goal: set five attribute mappings for my SAML application in IAM Identity Center:\nSubject = ${user:subject}\nname = ${user:name}\nemail = ${user:email}\ngroups = ${user:groups}\nusername = ${user:preferredUsername}\n\nThe steps I was given:\n1. On the page of the application Tidewater, choose Actions, then “Edit attribute mappings”.\n2. In the row Subject, which is already there, paste ${user:subject}.\n3. Choose the “Add new attribute mapping” button. Type name on the left and paste ${user:name} on the right.\n4. Do the same for email, for groups and for username.\n5. Choose the “Save changes” button.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  },
  "group": {
    "task": "Make the group for admins",
    "parts": [
      "group"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Make the group for admins.\n\nMy goals, in this order:\n1. create a group called Tidewater admins in IAM Identity Center with me in it. Its members can change everything in Tidewater\n2. copy its Group ID.\n\nThe steps I was given:\n1. Open IAM Identity Center in AWS. Its address is console.aws.amazon.com/singlesignon.\n2. In the menu on the left, choose Groups, then the “Create group” button.\n3. Type the name Tidewater admins.\n4. Under “Add users to group”, tick your own name.\n5. Choose the “Create group” button.\n6. Already have the group? Choose its name, then the “Add users to group” button. Tick your name and choose the “Add users” button.\n7. Choose the group’s name in the list. Under “General Information”, press the copy button beside “Group ID”.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  },
  "users-group": {
    "task": "Make a group for other people",
    "parts": [
      "users-group"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Make a group for other people.\n\nMy goals, in this order:\n1. create a group called Tidewater users in IAM Identity Center. Its members only get a page of their own\n2. copy its Group ID.\n\nThe steps I was given:\n1. Open IAM Identity Center in AWS. Its address is console.aws.amazon.com/singlesignon.\n2. In the menu on the left, choose Groups, then the “Create group” button.\n3. Type the name Tidewater users.\n4. Under “Add users to group”, tick the people. You can also add them later.\n5. Choose the “Create group” button.\n6. Already have the group? Choose its name.\n7. Choose the group’s name in the list. Under “General Information”, press the copy button beside “Group ID”.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  },
  "assign": {
    "task": "Choose who may sign in",
    "parts": [
      "assign"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Choose who may sign in.\n\nMy goal: assign two groups, called Tidewater admins and Tidewater users, to my SAML application in IAM Identity Center.\n\nThe steps I was given:\n1. In the menu on the left, under “Application assignments”, choose Applications. Then choose the tab “Customer managed” and the name Tidewater.\n2. Under “Assigned users and groups”, choose the “Assign users and groups” button.\n3. Type Tidewater admins in the search box and pick the group. Do the same for Tidewater users.\n4. Choose the Done button.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  },
  "assign-admins": {
    "task": "Choose who may sign in",
    "parts": [
      "assign-admins"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Choose who may sign in.\n\nMy goal: assign one group, called Tidewater admins, to my SAML application in IAM Identity Center.\n\nThe steps I was given:\n1. In the menu on the left, under “Application assignments”, choose Applications. Then choose the tab “Customer managed” and the name Tidewater.\n2. Under “Assigned users and groups”, choose the “Assign users and groups” button.\n3. Type Tidewater admins in the search box and pick the group.\n4. Choose the Done button.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  },
  "stack": {
    "task": "Create the setup in AWS",
    "parts": [
      "stack",
      "details",
      "options",
      "review",
      "outputs"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Create the setup in AWS.\n\nMy goals, in this order:\n1. upload the file tidewater-s3-setup.yaml on the CloudFormation page “Create stack” and choose the Next button\n2. keep the stack name “tidewater-s3” and the parameters as they are, and choose the Next button\n3. tick the box that starts “I acknowledge” on the page “Configure stack options”, and understand what it allows\n4. review the stack “tidewater-s3” and choose the Submit button. If it fails, help me read the Events tab\n5. wait for CREATE_COMPLETE, open the Outputs tab and open the link in the row FinishInTidewater. If it fails, help me read the Events tab.\n\nThe steps I was given:\n1. Check the account number and the region at the top right.\n2. Under “Prerequisite - Prepare template”, keep “Choose an existing template”.\n3. Under “Specify template”, choose “Upload a template file”, then the “Choose file” button.\n4. Pick tidewater-s3-setup.yaml from your Downloads folder, then choose the Next button.\n5. Leave the stack name as tidewater-s3.\n6. Leave everything under Parameters as it is.\n7. Choose the Next button.\n8. Scroll down to the end of the page.\n9. Tick the box that starts “I acknowledge”. It lets the file create the role Tidewater works with.\n10. Choose the Next button.\n11. Check that the stack is called tidewater-s3.\n12. Scroll down and choose the Submit button. This is where things are created.\n13. Wait until the status is CREATE_COMPLETE. This takes about 2 minutes.\n14. Choose the Outputs tab.\n15. In the row FinishInTidewater, open the link.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  },
  "other-stack": {
    "task": "Delete the stack in the other account",
    "parts": [
      "del"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Delete the stack in the other account.\n\nMy goal: delete the CloudFormation stack called “tidewater-s3” in the wrong account, and check with me first that I’m in the right account and region.\n\nThe steps I was given:\n1. Open that account in AWS, then open CloudFormation.\n2. Check the region at the top right. It must be the one you chose in Tidewater.\n3. Tick the stack called tidewater-s3. Check the account number once more.\n4. Choose the Delete button, then confirm.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  },
  ...TOOL_PAGES,
  ...NEW_ACCOUNT_PAGES,
} as const satisfies Record<string, HelpTexts>;

/** The pages that have help here. */
export type HelpPage = keyof typeof PAGES;

const STACKS: Record<string, { confirm: HelpPage; other: HelpPage }> = { "tidewater-s3": { confirm: "stack", other: "other-stack" }, ...TOOL_STACKS };
/** The help that names this stack, on "Confirm on AWS" and on "This is a different AWS account"; none for a stack with another name. */
export const stackHelp = (stack: string) => (Object.hasOwn(STACKS, stack) ? STACKS[stack] : undefined);

/** The words around the help. */
export const HELP_WORDS = {
  how: "Show me how",
  ask: "Ask an AI assistant",
  part: (n: number, of: number) => `Part ${n} of ${of}`,
  see: HELP_HEADS.see,
  different: HELP_HEADS.different,
  next: (title: string) => `Next: ${title.charAt(0).toLowerCase()}${title.slice(1)}`,
  back: "Back",
  stuck: "Still stuck? Ask an AI assistant",
  whole: (task: string) => `${task}. This is the whole prompt. Copy it, then paste it into the assistant you use.`,
  copy: "Copy prompt",
  copied: "Copied",
  copyOpen: (name: string) => `Copy and open ${name} ↗`,
  pasteInto: (name: string) => `Copied. Paste it into ${name}`,
  // The console's own words for a refused copy (components/ui/copy-box.tsx).
  byHand: "The browser did not let the console copy. The text is selected: press Ctrl+C (Cmd+C on a Mac), or hold it and pick Copy.",
  safe: "Tidewater sends nothing. Your account number, your addresses and your files are not in the prompt. Never paste a password, a code or an access key into an assistant. It can be wrong, so check what it says against AWS’s page.",
  steps: "Back to the steps",
  drawing: "A simple drawing, not a picture of AWS’s page.",
} as const;

/** The plain front pages: nothing is ever added to these addresses. */
export const ASSISTANTS = [["Claude", "https://claude.ai/"], ["ChatGPT", "https://chatgpt.com/"]] as const;
