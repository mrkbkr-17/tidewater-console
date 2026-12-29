// The words behind "?" and the star for EC2 and Redshift.
// They say that the setup file is in the Downloads folder, where the console itself saves it (tools/own-file.ts). Fixed texts, as in help-texts.ts.

/** The parts of the help, by key. */
export const TOOL_PARTS = {
  "ec2-stack": {
    "title": "Upload the setup file",
    "steps": [
      "Check the account number and the region at the top right.",
      "Under “Prerequisite - Prepare template”, keep “Choose an existing template”.",
      "Under “Specify template”, choose “Upload a template file”, then the “Choose file” button.",
      "Pick tidewater-ec2-setup.json from your Downloads folder, then choose the Next button."
    ],
    "see": "A page called “Specify stack details”.",
    "different": "If AWS shows a list of stacks, choose the “Create stack” button, then “With new resources (standard)”.",
    "drawing": null
  },
  "ec2-details": {
    "title": "Check the stack’s name",
    "steps": [
      "Leave the stack name as tidewater-ec2.",
      "Under Parameters there is nothing to fill in.",
      "Choose the Next button."
    ],
    "see": "A page called “Configure stack options”.",
    "different": "If the stack name is empty, type tidewater-ec2. If AWS says it already exists, stop and look at that stack first.",
    "drawing": null
  },
  "ec2-options": {
    "title": "Allow AWS to create the role",
    "steps": [
      "Scroll down to the end of the page.",
      "Tick the box that starts “I acknowledge”. It lets the file create the role Tidewater works with, and the way this computer signs in to AWS (IAM Roles Anywhere). If you picked “Everything Tidewater can do with your servers”, it also creates a role for the servers you make in Tidewater.",
      "Choose the Next button."
    ],
    "see": "A page called “Review and create”.",
    "different": "The box may be on the next page instead. If AWS says you aren’t allowed to create roles, ask the person who manages your AWS account.",
    "drawing": [
      "tick",
      "I acknowledge that …"
    ]
  },
  "ec2-review": {
    "title": "Create it",
    "steps": [
      "Check that the stack is called tidewater-ec2.",
      "Scroll down and choose the Submit button. This is where things are created."
    ],
    "see": "The stack tidewater-ec2 with the status CREATE_IN_PROGRESS.",
    "different": "If it says ROLLBACK or FAILED, open the Events tab. The first red line says why.",
    "drawing": null
  },
  "ec2-outputs": {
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
  "ec2-del": {
    "title": "Delete the stack in the other account",
    "steps": [
      "Open that account in AWS, then open CloudFormation.",
      "Check the region at the top right. It must be the one you chose in Tidewater.",
      "Tick the stack called tidewater-ec2. Check the account number once more.",
      "Choose the Delete button, then confirm."
    ],
    "see": "The status DELETE_IN_PROGRESS. Then the stack leaves the list.",
    "different": "If it isn’t in the list, look in the other regions. Don’t delete a stack with another name.",
    "drawing": null
  },
  "redshift-stack": {
    "title": "Upload the setup file",
    "steps": [
      "Check the account number and the region at the top right. It must be the region your warehouses are in.",
      "Under “Prerequisite - Prepare template”, keep “Choose an existing template”.",
      "Under “Specify template”, choose “Upload a template file”, then the “Choose file” button.",
      "Pick tidewater-redshift-setup.json from your Downloads folder, then choose the Next button."
    ],
    "see": "A page called “Specify stack details”.",
    "different": "If AWS shows a list of stacks, choose the “Create stack” button, then “With new resources (standard)”.",
    "drawing": null
  },
  "redshift-details": {
    "title": "Check the stack’s name",
    "steps": [
      "Leave the stack name as tidewater-redshift.",
      "Leave everything under Parameters as it is. UsedBy stays empty.",
      "Choose the Next button."
    ],
    "see": "A page called “Configure stack options”.",
    "different": "If the stack name is empty, type tidewater-redshift. If AWS says it already exists, stop and look at that stack first.",
    "drawing": null
  },
  "redshift-options": {
    "title": "Allow AWS to create the role",
    "steps": [
      "Scroll down to the end of the page.",
      "Tick the box that starts “I acknowledge”. It lets the file create the role Tidewater works with, and the way this computer signs in to AWS (IAM Roles Anywhere).",
      "Choose the Next button."
    ],
    "see": "A page called “Review and create”.",
    "different": "The box may be on the next page instead. If AWS says you aren’t allowed to create roles, ask the person who manages your AWS account.",
    "drawing": [
      "tick",
      "I acknowledge that …"
    ]
  },
  "redshift-review": {
    "title": "Create it",
    "steps": [
      "Check that the stack is called tidewater-redshift.",
      "Scroll down and choose the Submit button. This is where things are created."
    ],
    "see": "The stack tidewater-redshift with the status CREATE_IN_PROGRESS.",
    "different": "If it says ROLLBACK or FAILED, open the Events tab. The first red line says why.",
    "drawing": null
  },
  "redshift-outputs": {
    "title": "Come back to Tidewater",
    "steps": [
      "Wait until the status is CREATE_COMPLETE. This takes about 2 minutes.",
      "Choose the Outputs tab.",
      "In the row FinishInTidewater, open the link."
    ],
    "see": "Tidewater opens, tests the connection and looks for your warehouses. If you have more than one, you choose one on Redshift’s page.",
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
  "redshift-del": {
    "title": "Delete the stack in the other account",
    "steps": [
      "Open that account in AWS, then open CloudFormation.",
      "Check the region at the top right. It must be the one you chose in Tidewater.",
      "Tick the stack called tidewater-redshift. Check the account number once more.",
      "Choose the Delete button, then confirm."
    ],
    "see": "The status DELETE_IN_PROGRESS. Then the stack leaves the list.",
    "different": "If it isn’t in the list, look in the other regions. Don’t delete a stack with another name.",
    "drawing": null
  }
} as const;

/** By page, as PAGES in help-texts.ts. */
export const TOOL_PAGES = {
  "ec2-stack": {
    "task": "Create the setup in AWS",
    "parts": [
      "ec2-stack",
      "ec2-details",
      "ec2-options",
      "ec2-review",
      "ec2-outputs"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Create the setup in AWS.\n\nMy goals, in this order:\n1. upload the file tidewater-ec2-setup.json on the CloudFormation page “Create stack” and choose the Next button\n2. keep the stack name “tidewater-ec2” and choose the Next button\n3. tick the box that starts “I acknowledge” on the page “Configure stack options”, and understand what it allows\n4. review the stack “tidewater-ec2” and choose the Submit button. If it fails, help me read the Events tab\n5. wait for CREATE_COMPLETE, open the Outputs tab and open the link in the row FinishInTidewater. If it fails, help me read the Events tab.\n\nThe steps I was given:\n1. Check the account number and the region at the top right.\n2. Under “Prerequisite - Prepare template”, keep “Choose an existing template”.\n3. Under “Specify template”, choose “Upload a template file”, then the “Choose file” button.\n4. Pick tidewater-ec2-setup.json from your Downloads folder, then choose the Next button.\n5. Leave the stack name as tidewater-ec2.\n6. Under Parameters there is nothing to fill in.\n7. Choose the Next button.\n8. Scroll down to the end of the page.\n9. Tick the box that starts “I acknowledge”. It lets the file create the role Tidewater works with, and the way this computer signs in to AWS (IAM Roles Anywhere). If you picked “Everything Tidewater can do with your servers”, it also creates a role for the servers you make in Tidewater.\n10. Choose the Next button.\n11. Check that the stack is called tidewater-ec2.\n12. Scroll down and choose the Submit button. This is where things are created.\n13. Wait until the status is CREATE_COMPLETE. This takes about 2 minutes.\n14. Choose the Outputs tab.\n15. In the row FinishInTidewater, open the link.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  },
  "ec2-other-stack": {
    "task": "Delete the stack in the other account",
    "parts": [
      "ec2-del"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Delete the stack in the other account.\n\nMy goal: delete the CloudFormation stack called “tidewater-ec2” in the wrong account, and check with me first that I’m in the right account and region.\n\nThe steps I was given:\n1. Open that account in AWS, then open CloudFormation.\n2. Check the region at the top right. It must be the one you chose in Tidewater.\n3. Tick the stack called tidewater-ec2. Check the account number once more.\n4. Choose the Delete button, then confirm.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  },
  "redshift-stack": {
    "task": "Create the setup in AWS",
    "parts": [
      "redshift-stack",
      "redshift-details",
      "redshift-options",
      "redshift-review",
      "redshift-outputs"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Create the setup in AWS.\n\nMy goals, in this order:\n1. upload the file tidewater-redshift-setup.json on the CloudFormation page “Create stack” and choose the Next button\n2. keep the stack name “tidewater-redshift” and the parameters as they are, and choose the Next button\n3. tick the box that starts “I acknowledge” on the page “Configure stack options”, and understand what it allows\n4. review the stack “tidewater-redshift” and choose the Submit button. If it fails, help me read the Events tab\n5. wait for CREATE_COMPLETE, open the Outputs tab and open the link in the row FinishInTidewater. If it fails, help me read the Events tab.\n\nThe steps I was given:\n1. Check the account number and the region at the top right. It must be the region your warehouses are in.\n2. Under “Prerequisite - Prepare template”, keep “Choose an existing template”.\n3. Under “Specify template”, choose “Upload a template file”, then the “Choose file” button.\n4. Pick tidewater-redshift-setup.json from your Downloads folder, then choose the Next button.\n5. Leave the stack name as tidewater-redshift.\n6. Leave everything under Parameters as it is. UsedBy stays empty.\n7. Choose the Next button.\n8. Scroll down to the end of the page.\n9. Tick the box that starts “I acknowledge”. It lets the file create the role Tidewater works with, and the way this computer signs in to AWS (IAM Roles Anywhere).\n10. Choose the Next button.\n11. Check that the stack is called tidewater-redshift.\n12. Scroll down and choose the Submit button. This is where things are created.\n13. Wait until the status is CREATE_COMPLETE. This takes about 2 minutes.\n14. Choose the Outputs tab.\n15. In the row FinishInTidewater, open the link.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  },
  "redshift-other-stack": {
    "task": "Delete the stack in the other account",
    "parts": [
      "redshift-del"
    ],
    "prompt": "I’m setting up Tidewater, a console that I run on my own computer to manage things in my AWS account. You may not know it, so go by what I tell you here.\n\nWhat I’m doing now: Delete the stack in the other account.\n\nMy goal: delete the CloudFormation stack called “tidewater-redshift” in the wrong account, and check with me first that I’m in the right account and region.\n\nThe steps I was given:\n1. Open that account in AWS, then open CloudFormation.\n2. Check the region at the top right. It must be the one you chose in Tidewater.\n3. Tick the stack called tidewater-redshift. Check the account number once more.\n4. Choose the Delete button, then confirm.\n\nPlease help me like this:\n- Help only with this task. Give me one step at a time, in plain words, and wait until I say it’s done.\n- AWS changes its pages. If my screen looks different, ask me what I see. Don’t guess.\n- Tell me before any step that costs money, deletes something or changes who can sign in.\n- Never ask me for passwords, sign-in codes, access keys or account numbers. If I’m about to share one, tell me to leave it out."
  }
} as const;

/** By the name of the stack a tool makes (its tpl.STACK_NAME): the texts name that stack, so a stack with another name has none. */
export const TOOL_STACKS = {
  "tidewater-ec2": { confirm: "ec2-stack", other: "ec2-other-stack" },
  "tidewater-redshift": { confirm: "redshift-stack", other: "redshift-other-stack" },
} as const;
