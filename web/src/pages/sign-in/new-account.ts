import { useQuery } from "@tanstack/react-query";
import { getJson } from "@/lib/api";
import { uploadPage } from "@/pages/first-run/connect-api";
import { isAccount, keepPlace, placeNow } from "./state";

// A separate AWS account for Tidewater, made by the person (tool_steps/new_account.py): where it stands, and where its three pages are. They start from
// "Which AWS account should Tidewater manage?" and lead back to it with the account's number.

/** Where the server keeps the new account. */
export const NEW_ACCOUNT = "/api/v1/setup/new-account";
/** The name the file for AWS is saved under. */
export const FILE_NAME = "tidewater-new-account.yaml";
/** The three pages, in order. */
export const NEW_PAGES = ["new-account-name", "new-account-email", "new-account-make"] as const;
/** One of the three. */
export type NewPage = (typeof NEW_PAGES)[number];
/** Whether an address names one of them. */
export const isNewPage = (p: string): p is NewPage => NEW_PAGES.some((x) => x === p);

/** How far the new account is. account: its number, only once it is made. */
export interface NewAccount {
  offered: boolean; state: "off" | "named" | "started" | "made"; name: string; email: string; account: string;
  /** What AWS puts in the new account for the main one to open it with. */ role: string;
  /** AWS's page for uploading the file. */ upload: string;
}
const text = (v: unknown) => (typeof v === "string" ? v : "");
/** Enough of an email address to send it on; AWS has the last word. */
export const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Read with care: an answer that is not this route's counts as not offered. */
export function readNew(raw: unknown): NewAccount {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const account = text(r.account), upload = text(r.upload);
  const state = r.state === "made" && !isAccount(account) ? "off" : (["named", "started", "made"] as const).find((s) => s === r.state) ?? "off";
  return { offered: r.offered === true, state, name: text(r.name), email: text(r.email), account: state === "made" ? account : "", role: text(r.role),
    upload: uploadPage(upload) };
}

/** Asked again whenever the window is looked at: AWS brings the person back in another tab. No page waits on a failure. */
export const useNewAccount = (enabled = true) => useQuery({ queryKey: ["new-account"], enabled, retry: false, refetchOnWindowFocus: "always",
  queryFn: async () => readNew(await getJson(NEW_ACCOUNT)) });

/** The page the three start from and lead back to. */
export const ASKED = "/first-run#account";
/** The account's pages begin (or go on) here. An account that is there is never made again. */
export function start(now: NewAccount): string {
  keepPlace({ apart: "tools" });
  return now.state === "made" ? ASKED : now.state === "started" ? "/first-run/new-account-make" : "/first-run/new-account-name";
}

/** Whether the setup goes on in the new account: it is there, and the person did not pick one they already have since. */
export const inNew = (now: NewAccount | undefined) => now?.state === "made" && !!placeNow().apart;

/** AWS's Switch Role page, filled in. The account and the role are in AWS's guide; the name to show is not, so AWS may leave it out. */
export const switchRole = (now: NewAccount) => "https://signin.aws.amazon.com/switchrole?" +
  Object.entries({ account: now.account, roleName: now.role || "OrganizationAccountAccessRole", displayName: now.name })
    .map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&");
