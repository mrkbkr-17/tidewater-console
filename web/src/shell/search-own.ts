import { THEMES, savedTheme } from "@/lib/theme";
import { entry, type Entry, type Found } from "./search-find";
import type { NavSection } from "./nav";

// The console's own part of the search: everyday words for its pages, its settings and its two tasks. Only what the menu holds for this person
// is offered, so nobody finds a page that is not theirs.

/** Words that find a page of the console's own, by its address. Never drawn. */
export const PAGE_WORDS: Record<string, string[]> = {
  "/services": ["health", "running", "tools", "plug-ins"],
  "/settings/tags": ["labels"],
  "/settings/naming": ["names", "pattern"],
  "/settings/people": ["users", "accounts", "invite", "roles", "colleague"],
  "/settings/sign-in": ["login", "password", "single sign-on", "sso"],
  "/settings/updates": ["version", "upgrade"],
  "/settings/tell-me": ["email", "slack", "teams", "notifications", "alerts", "messages"],
  "/settings/budget": ["money", "costs", "spending", "warning"],
  "/settings/aws": ["connect", "role", "credentials", "disconnect"],
  "/settings/appearance": ["theme", "dark", "light", "color", "colour"],
};

/** The settings on those pages, in the pages' own words. `setting` is the mark on the page (data-setting). */
const SETTINGS: { to: string; setting: string; label: string; page: string; line?: string; words: string[] }[] = [
  { to: "/settings/tags", setting: "tag-rules", label: "Your tags", page: "Tags", line: "One list for every tool.", words: ["labels", "required", "rules", "environments", "projects"] },
  { to: "/settings/naming", setting: "naming-patterns", label: "Naming patterns", page: "Naming", line: "How every Tidewater tool names what it makes.", words: ["names", "rule"] },
  { to: "/settings/sign-in", setting: "authenticator-app", label: "Authenticator app", page: "Sign-in", line: "With this on, someone who learns the admin password still can’t get in.",
    words: ["two factor", "2fa", "mfa", "code", "phone", "login", "secure"] },
  { to: "/settings/people", setting: "groups", label: "Groups", page: "People", line: "Who can use Tidewater. You add and remove people in AWS.", words: ["team", "permission", "users"] },
  { to: "/settings/updates", setting: "channel", label: "Channel", page: "Updates", words: ["version", "early", "stable", "release"] },
  { to: "/settings/updates", setting: "look", label: "Look for updates", page: "Updates", words: ["version", "upgrade", "daily", "check"] },
  ...([["where", "Where", ["email", "slack", "teams", "address"]], ["what", "What", ["kinds", "alerts"]], ["how-often", "How often", ["daily", "frequency"]],
    ["quiet-hours", "Quiet hours", ["night", "sleep", "weekend"]]] as const).map(([setting, label, words]) => ({ to: "/settings/tell-me", setting, label, page: "Tell me",
    line: "A short message outside the console when something needs you.", words: ["notifications", "messages", ...words] })),
  { to: "/settings/appearance", setting: "theme", label: "Theme", page: "Appearance", line: "How the console looks on this computer.", words: ["dark", "light", "color", "colour", "high contrast", "night"] },
];

/** The settings of the console's own pages, for whoever has those pages in the menu. */
export function ownSettings(sections: NavSection[]): Entry[] {
  const seen = new Set(sections.flatMap((s) => s.tabs.map((t) => t.to)));
  return SETTINGS.filter((s) => seen.has(s.to)).map((s) => entry({ id: `set:${s.to}:${s.setting}`, kind: "set", label: s.label, line: s.line, where: `Settings · ${s.page}`, to: s.to,
    setting: s.setting, now: s.setting === "theme" ? THEMES.find((t) => t.value === savedTheme())?.label : undefined }, { place: s.page, words: s.words }));
}

/** Add or remove someone. `common` ones may stand under Common tasks. */
export function ownTasks(sections: NavSection[], team: boolean): { e: Entry; common: boolean }[] {
  const seen = new Set(sections.flatMap((s) => s.tabs.map((t) => t.to)));
  const task = (f: Omit<Found, "kind" | "id">, words: string[], place = f.where) => entry({ ...f, kind: "task", id: `task:${f.to}` }, { words, place });
  return [
    ...(team && seen.has("/settings/people") ? [{ common: false, e: task({ label: "Add or remove someone", line: "You do this in AWS. Tidewater can’t change people or groups there.", where: "Settings · People", to: "/settings/people/in-aws" },
      ["user", "invite", "account", "colleague", "person"], "People") }] : []),
  ];
}
