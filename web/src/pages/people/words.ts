// Every word of the People pages (Settings > People, its cards and the pages under it), in one place, easy to swap.

/** What the group for admins opens. */
const OPENS = "Open this console, with all its tools and settings.";

/** The words, by page and card. */
export const P = {
  title: "People",
  sub: "Who can use Tidewater. You add and remove people in AWS.",
  subAlone: "Who can use Tidewater.",
  loading: "people and groups",
  inSample: "This is the sample. It has one made-up admin and no AWS groups.",
  add: "Add or remove someone",
  notKnown: "Not known",
  back: "Back", backTo: "Back to People", cancel: "Cancel", close: "Close",

  file: ["Sign-in is set in the console’s settings file.", "This list shows only people who have signed in here before."],
  noRead: {
    refused: "AWS doesn’t let Tidewater read the groups.",
    failed: "Tidewater couldn’t read the AWS groups just now.",
    line: "So this list shows only people who have signed in here before.",
    why: "Details",
  },
  notWhole: "The AWS group is very large, so some people may be missing from this list.",
  empty: {
    title: (g: string) => `No one is in the group ${g}.`,
    line: "Only the admin account can open this console now. Add someone to the group in AWS.",
    button: "Add someone",
  },
  alone: {
    title: "Only the admin account can sign in.",
    line: "To let other people in, set up AWS sign-in. It uses an AWS group for admins.",
    button: "Set up AWS sign-in",
    rows: [["Admins", OPENS]],
  },

  group: {
    title: "Admins", line: OPENS,
    aws: "AWS group", people: "People",
    change: "Use another group",
  },
  list: {
    title: "Everyone", find: "Find a person", show: "Show",
    name: "Name", group: "Group", last: "Last sign-in",
    admins: "Admins",
    now: "Now", today: "Today", yesterday: "Yesterday", never: "Not signed in yet",
    gone: "No longer in the AWS group",
    none: "No one matches. Try another name.",
    count: (n: number) => (n === 1 ? "1 person" : `${n} people`),
  },
  person: {
    last: (when: string) => `Last sign-in: ${when}.`,
    never: "Not signed in yet.",
    admin: ["Admin", (g: string) => `In the AWS group ${g}. Opens this console, with all its tools and settings.`],
    change: (first: string) => `To change this, add ${first} to a group or remove ${first} from it in AWS.`,
    signOut: "Sign out now",
    signedOut: (first: string) => `${first} is signed out, and can sign in again.`,
    inAws: "Add or remove in AWS",
  } as const,
  account: {
    title: "The admin account",
    line: "The admin account isn’t in an AWS group. Its password works even when AWS sign-in doesn’t, so you can always get in.",
    leaving: "Leaving? Hand it over: the next person types a new name and password, with the recovery code from this computer.",
    how: "How to get the recovery code",
    run: "Run this on the computer Tidewater is on.",
    command: "sudo tidewater-console setup-code",
  },

  id: "Group ID", name: "Group name",
  wrongId: "That isn’t a Group ID. It has parts with dashes between them, like 1a2b3c4d-5e6f-7081-92a3-b4c5d6e7f809. Copy it again from the group’s page in AWS.",
  wrongName: "Type the group’s name, not its ID.",
  change: {
    title: "Use another group for admins", line: "Everyone in the new group becomes an admin. Everyone who isn’t in it loses this console.",
    first: "Assign the new group to Tidewater in AWS first. Tidewater then checks that you’re in it, so you don’t lock yourself out.", next: "Next: check that you’re in the group",
  },

  check: {
    title: "Check that you’re in the new group",
    lead: "So you don’t lock yourself out. Nothing changes yet.",
    todo: "What to do",
    steps: [["Sign out of AWS", "Open your AWS sign-in page and choose “Sign out” there."],
      ["Come back here and choose “Sign in and check”", "AWS asks you to sign in. After that you’re back in Tidewater."]],
    button: "Sign in and check",
    notIn: (g: string) => `AWS didn’t say you’re in ${g}.`,
    notInLine: "Add yourself to the group in AWS. Then sign out of your AWS sign-in page and check again.",
    other: (who: string) => `AWS signed in ${who}, not you.`,
    otherLine: "Sign out of your AWS sign-in page. Then check again with your own sign-in.",
    failed: "The check didn’t work",
    in: (g: string) => `You’re in ${g}`,
    inLine: (who: string, email: string) => `AWS signed you in as ${who}${email ? ` (${email})` : ""}.`,
    use: (g: string) => `Use ${g} for admins?`,
    once: "If you were added to this group after you signed in here, Tidewater asks you to sign in once more.",
    yes: "Use this group", no: "Not now",
    done: (g: string) => `${g} is the group for admins now.`,
    loading: "the check",
  },

  inaws: {
    title: "Add or remove someone",
    lead: "You do this in AWS. Tidewater can’t change people or groups there.",
    addTitle: "Add someone: what to do on AWS",
    removeTitle: "Remove someone: what to do on AWS",
    group: "In the menu on the left, choose Groups, then the group’s name",
    add: ["Choose the “Add users to group” button", "Tick the person, then choose the “Add users” button. Not in the list? Add them first under Users."],
    again: ["Ask them to sign in again", "If they were signed in to AWS already, they sign out there first."],
    remove: "Tick the person, then choose the “Remove users from group” button",
    hurry: (m: number) => ["In a hurry? Come back here and choose “Sign out now” on their card", `Otherwise they can stay signed in for up to ${m} minutes.`],
    elsewhere: "Our people come from Microsoft Entra or Okta",
    elsewhereLine: "Then add or remove them there, in the group you use for Tidewater. The change reaches AWS by itself.",
  },
};

/** The first word of a name. */
export const firstName = (name: string) => name.split(" ")[0];
