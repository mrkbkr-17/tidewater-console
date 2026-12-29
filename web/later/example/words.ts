// Every word of "Look around with example data", in one place.

/** The page's address in the web app. The first setup page's two "Look around with example data" buttons go here. */
export const EXAMPLE_PATH = "/example";
/** The way back: the setup pages, which carry on where they were left (their progress is kept on the server). */
export const SETUP_PATH = "/first-run";

/** The name that stands in the box of a new example bucket. */
export const DEFAULT_NAME = "example-co-new-project";
/** The regions an example bucket can be made in. */
export const REGIONS = ["us-east-1", "us-west-2", "eu-west-1"] as const;
/** 3 to 63 lowercase letters, numbers and hyphens, a letter or number at each end. */
export const NAME_SHAPE = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;

/** One made-up bucket of the example, as its list shows it. */
export type Bucket = readonly [name: string, region: string, size: string, who: string];
/** Made up. None of it comes from an AWS account, and none of it is sent anywhere. */
export const BUCKETS: readonly Bucket[] = [
  ["example-co-photos", "us-east-1", "238 GB", "Private"],
  ["example-co-backups", "us-east-1", "141 GB", "Private"],
  ["example-co-reports", "us-west-2", "28 GB", "Private, shared with 1 team"],
  ["example-co-website-files", "us-east-1", "4.1 GB", "Private"],
  ["example-co-scans", "eu-west-1", "0.9 GB", "Private"],
  ["example-co-logs", "us-east-1", "0.2 GB", "Private"],
];

/** The words of the example pages. */
export const X = {
  under: "Example data",
  menu: ["Home", "Buckets", "Costs", "History", "Settings"],
  menuName: "Pages",
  foot: "Example data. Not connected to AWS.",
  barBold: "Example data.",
  bar: "These buckets are made up and nothing here is connected to AWS. Everything works, so try it: changes you make stay in the example and are gone when you leave it.",
  connect: "Connect my AWS account",
  title: "Home",
  lead: "This is what Tidewater looks like once it’s connected.",
  numbers: "In numbers",
  kpis: (buckets: number): [string, string][] => [["Buckets", String(buckets)], ["Stored", "412 GB"], ["This month, so far", "$9.48"], ["Open to the public", "0"]],
  buckets: "Buckets",
  newBucket: "New bucket",
  columns: ["Name", "Region", "Size", "Who can use it"],
  leaving: ["Leaving example data is one click: choose ", "Connect my AWS account", ". The made-up buckets go away and setup starts where you left it."],
  formNote: "Example data. This is the real form, working on made-up buckets. Nothing is made in AWS.",
  name: "Bucket name",
  nameWrong: "Use 3 to 63 lowercase letters, numbers and hyphens.",
  region: "Region",
  seePlan: "See the plan",
  planNote: "Example data. Nothing is made in AWS.",
  plan: "The plan",
  make: "Make the bucket ",
  makeHow: (region: string) => `In ${region}. Private, encrypted, versions kept.`,
  cost: "Cost",
  costHow: "Free until you store files in it.",
  agree: "Agree and make it",
  back: "Back",
  newSize: "0 GB",
  newWho: "Private",
  loading: "the example",
};
