import { useQuery } from "@tanstack/react-query";
import { postJson } from "@/lib/api";
import { isAws } from "@/lib/aws-window";
import { usePortal } from "@/pages/sign-in/state";

// The way into an AWS account, for every button that sends a person to work there. The server builds the address and checks each part of it
// (tidewater_console/aws_link.py); the page only opens it.

/** The pages of AWS the setup itself opens. */
export type AwsPage = "create-stack" | "stacks" | "budgets";
/** Pages of AWS the steps inside the tools lead to, as tidewater_console/aws_link.py has them (PLAIN): for who may not ask the server. */
export const AWS_PAGES = {
  tags: "https://us-east-1.console.aws.amazon.com/billing/home#/tags",
  costs: "https://console.aws.amazon.com/costmanagement/",
  "compute-optimizer": "https://console.aws.amazon.com/compute-optimizer/",
  "identity-center": "https://console.aws.amazon.com/singlesignon/",
} as const;
/** tool: an address a tool sent for one of its steps (`to`); the server takes only a page of AWS's own console. */
export type StepPage = keyof typeof AWS_PAGES | "tool";
/** What is to be opened. */
export interface Place { page: AwsPage | StepPage; /** Only with "tool". */ to?: string; region?: string; /** The tool's stack: the name for a new one, or the one AWS sent back. */ stack?: string;
  /** The account of the connection the page is about: of a tool that is on, or what the person gave. */ account?: string | null;
  /** The page's address as another answer of the server has it, for when this one can't be read. */ plain?: string }
/** How to get there. both: the sign-in page with the account chosen. portal: the sign-in page alone. number: only the number is known. */
export interface Way { kind: "both" | "portal" | "number" | "none"; open: string; page: string; portal: string }

/** The region and the stack's name in an address the server sent: of the page that takes a file, or of the list of stacks. null: another page. */
export function stackIn(url = ""): { region: string; stack: string } | null {
  const m = /^https:\/\/([a-z0-9-]+)\.console\.aws\.amazon\.com\/cloudformation\/home\?region=\1#\/stacks(?:\/create\/template\?stackName|\?filteringText)=([A-Za-z][A-Za-z0-9-]*)/.exec(url);
  return m && { region: m[1], stack: m[2] };
}

const KINDS = ["both", "portal", "number", "none"];
/** undefined: still asked for. Not readable: AWS's page itself, when its address is known. */
export function useAwsWay(place: Place | null): Way | undefined {
  const kept = usePortal() ?? "";
  const { page = "", region = "", stack = "", account = "", plain = "", to = "" } = place ?? {};
  const q = useQuery({ queryKey: ["aws-link", page, region, stack, account, to, kept], enabled: !!place, retry: false, staleTime: 60_000,
    queryFn: () => postJson<Way>("/api/v1/setup/aws-link", { page, region, stack, account: account ?? "", ...(to && { to }) }) });   // a body: the number is in no address
  if (!place || q.isPending) return undefined;
  const w = q.data;
  if (w && KINDS.includes(w.kind) && isAws(w.open) && isAws(w.page) && (w.kind !== "portal" || isAws(w.portal))) return w;
  return { kind: account ? "number" : "none", open: plain, page: plain, portal: "" };
}
