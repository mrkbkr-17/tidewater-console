import type { ManyCards } from "@/lib/manage-many";

// The words of the pages to manage some or all buckets. The numbers, names and reasons are the tool's.

const n = (x: number) => x.toLocaleString("en-US");
/** "1 bucket", "1,200 buckets". */
export const many = (x: number) => `${n(x)} ${x === 1 ? "bucket" : "buckets"}`;
const them = (x: number, one: string, more: string) => (x === 1 ? one : more);

/** The words, by page. */
export const M = {
  // Settings: what is there now.
  have: "Buckets you already have", managed: "Managed by Tidewater", managedLine: "With size, cost and safety.", not: "Not managed", notLine: "You can choose these.",
  cannot: "Can’t be chosen", why: "See why",
  explain: "When Tidewater manages a bucket, you also see its size, cost and safety checks. Tidewater only adds tags. Your files, and who can open them, stay as they are.",
  all: (x: number) => (x === 1 ? "Manage the last bucket" : `Manage all ${many(x)}`), some: "Choose some of them", check: "You check everything before it changes.",
  none: (c: ManyCards) => (c.managed ? "Tidewater manages all the buckets you can choose." : c.cannot ? "There is no bucket here that you can choose." : "There are no buckets in this account yet."),
  never: "Tidewater hasn’t looked for your buckets yet. The next nightly check does.",
  look: "Look again", looking: "Checking…",
  view: "To take over buckets you already have, change what Tidewater may do to Manage.",
  going: (done: number, of: number) => `Tidewater is adding tags now: ${n(done)} of ${many(of)}.`, see: "See how far it is", last: "See the last result",
  // Settings: what is made later.
  later: "Buckets made later outside Tidewater", laterOn: "Tidewater manages them", laterOff: "You choose them",
  choose: "I choose them myself", chooseLine: "Recommended. A new bucket shows here in Settings as “Not managed”. Nothing changes on it until you choose it.",
  self: "Tidewater manages them by itself", selfLine: "In the check each night, Tidewater adds the tags below to each new bucket. It doesn’t ask you first.",
  save: "Save", savedOn: "Saved. Tidewater manages later buckets by itself.", savedOff: "Saved. You choose later buckets yourself.",
  // The list.
  title: "Buckets Tidewater doesn’t manage", tickLine: "Tick the ones you want Tidewater to manage. Nothing changes yet.", cantLine: "These can’t be chosen. Each one says why.",
  search: "Search name, region or tag", bucket: "Bucket", region: "Region", made: "Made in", pick: (b: string) => `Choose ${b}`, pickPage: "Choose every bucket on this page",
  noMatch: (q: string) => `No bucket matches “${q}”.`, empty: "No buckets here.", help: "What you can do",
  back: "Back to Settings", chosen: (x: number) => `${many(x)} chosen`, clear: "Clear", manage: (x: number) => `Manage ${many(x)}`,
  chooseAll: (x: number, q: string) => (q ? `Choose all ${n(x)} that match “${q}”` : `Choose all ${n(x)}`),
  allOf: (q: string) => `You chose all that match “${q}”. To choose others, clear this first.`,
  full: "That is the most you can tick one by one. Use a search and choose all that match.",
  previous: "Previous", next: "Next", range: (from: number, to: number, of: number) => `${n(from)} to ${n(to)} of ${n(of)}`,
  // Buckets to know about: a page of its own, with the result, and a line in Settings.
  notes: "Buckets to know about",
  notesLine: "Tidewater doesn’t manage some of these. Others have an owner or project that doesn’t follow the naming rule. Each one has its reason.",
  isManaged: "Managed", yes: "Yes", no: "No", reason: "Reason", onItsOwn: "Choose it on its own", searchNotes: "Search name, region or reason",
  notesCount: (x: number) => `Buckets to know about: ${n(x)}`, notesShort: "Not managed, or not following the naming rule. Each one has its reason.", seeTable: "See the table",
  // The form.
  one: "Manage a bucket you already have", formLine: "Answer once for all of them. Nothing changes yet.",
  formIntro: "These answers become tags on each bucket. If a bucket already has one of these tags, it keeps its own.",
  groups: "Do the buckets belong to different projects?", groupsLine: "Then choose them in smaller groups. For example, search for “crm”, choose those, and give them the project crm.",
  smaller: "Choose a smaller group", goBack: "Back", toCheck: "Next: check the changes",
  // Check.
  reading: "Tidewater is reading the tags", readingLine: "Nothing has changed yet.", of: (done: number, of: number) => `${n(done)} of ${many(of)}`,
  notRead: "The check stopped", again: "Check again",
  checkTitle: (x: number) => (x === 1 ? "Check before Tidewater manages it" : `Check before Tidewater manages ${many(x)}`),
  checkLine: (x: number) => `Nothing has changed yet. Tidewater only adds tags. Everything that uses the ${them(x, "bucket", "buckets")} keeps working.`,
  nothingLeft: "No bucket is left to manage", nothingLeftLine: "Every bucket you chose is left out. The reasons are below.",
  added: "Tags that are added",
  addedTo: (added: number, kept: number) => (!kept ? (added === 1 ? "Added." : `Added to all ${n(added)}.`)
    : `Added to ${many(added)}. ${kept === 1 ? "1 bucket keeps the one it has" : `${n(kept)} buckets keep the one they have`}.`),
  own: "Tags Tidewater adds for itself", ownLine: "They tell Tidewater that it manages the bucket, and that its settings stay as you had them.",
  same: "What stays the same", stays: ["Every file", "All settings, access and rules", "Every tag that is there now. Tidewater doesn’t replace any"], others: "All your other buckets",
  stop: "You can stop managing a bucket at any time. Tidewater’s own tags are then removed. Owner, Project and Environment stay.",
  tools: "Did Terraform or CloudFormation make some of these buckets?",
  toolsLine: "Tidewater leaves a bucket out only if it has a ManagedBy tag. Without that tag, the other tool may remove the new tags the next time it runs. You can leave those buckets out below.",
  theBuckets: (x: number) => (x === 1 ? "The bucket" : `The ${many(x)}`), searchThese: "Search these buckets", newTags: "New tags", onlyOwn: "Only Tidewater’s own",
  keeps: (list: string) => `Keeps ${list}`, leave: "Leave out", leaveOne: (b: string) => `Leave out ${b}`, left: (b: string) => `${b} is left out.`,
  leftOut: (x: number) => `${many(x)} ${them(x, "is", "are")} left out`, leftLine: "Nothing changes on them. You still see them in Settings.",
  more: (x: number) => `and ${n(x)} more`, seeAll: (x: number) => `See all ${n(x)}`, close: "Close",
  starting: "Starting…",
  // Working, and the result.
  working: "Tidewater is adding the tags", workingLine: "You can leave this page. Tidewater goes on. You see the result in Settings, Amazon S3.",
  noRun: "Nothing is running now.",
  done: (x: number) => `Tidewater now manages ${them(x, "this bucket", `these ${many(x)}`)}`, part: (x: number, of: number) => `Tidewater now manages ${n(x)} of these ${many(of)}`,
  saved: (x: number) => them(x, "Its tags are saved", "Their tags are saved"), nothingElse: "Nothing else changed.", tonight: "Size, cost and safety checks show after the next check, tonight.",
  laterNow: (mode: string) => `A bucket made later outside Tidewater ${mode === "manage" ? "gets managed by Tidewater" : "shows in Settings as “Not managed”"}. You can change that in Settings, Amazon S3.`,
  failed: (x: number) => (x === 1 ? "1 bucket isn’t managed yet" : `${n(x)} buckets aren’t managed yet`), unchanged: (x: number) => `Nothing changed on ${them(x, "it", "them")}`,
  notStarted: (x: number) => `${many(x)} ${them(x, "was", "were")} not started`,
  retry: (x: number) => (x === 1 ? "Try it again" : `Try these ${n(x)} again`), rest: (x: number) => `The other ${many(x)}`, savedPill: "Tags saved",
} as const;
