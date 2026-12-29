// The words of the Weekly summary. What a tool does not send has words of its own.

import { LEDGER_NAME } from "@/lib/ledger";

/** By part of the page. */
export const W = {
  title: "Weekly summary", sub: "Problems, costs and changes in the last 7 days, across all your tools.", open: "Open the weekly summary", which: "Which tools", again: "Try again",
  unknown: "Not known", least: "At least", foot: "All times are UTC.", estimate: "AWS may still change the last days, so the cost is an estimate.", only: "This page only shows. It sends nothing and changes nothing.",
  kinds: { needs: "Still needs somebody", broke: "What broke", changed: "What was changed" },
  lines: { needs: "What still needs somebody today.", broke: (days: string) => `What stopped working from ${days}, and when it worked again.`, changed: (days: string) => `Who changed what from ${days}, newest first.` },
  fresh: "The first summary of problems and costs will be here after Tidewater has collected some data.",
  none: { needs: "Nothing needs anybody", broke: "Nothing broke", changed: "Nothing was changed" },
  read: { title: "What this page reads", glue: "Runs that failed and worked again, and what needs somebody", ec2: "Servers that AWS stopped or that missed a set time, and what needs somebody",
    bedrock: "Models with many failed or refused calls, by the day, and what needs somebody", redshift: "Hours with many failed queries, late backups, warehouses that could not be used, and what needs somebody",
    s3: "Tidewater's sign-in to AWS, encryption keys S3 could not use, files that were not copied, and what needs somebody", cloudtrail: "What was changed in AWS, and by whom", costs: "What each day cost, and what needs somebody",
    catalog: "Changed descriptions, owners, marks, words and columns, and what needs somebody", catalogOld: "What needs somebody. It does not send what was changed.", other: "What needs somebody. It does not keep a list of what broke",
    only: "You see only tools you may open. Somebody who may not open CloudTrail does not see who changed what in AWS." },
  noTrail: "AWS CloudTrail is not in your menu, so who changed what in AWS is not known.",
  unread: "Nothing could be read, so something may have changed.",
  quietAws: "Nothing was changed in AWS", unknownAws: "What was changed in AWS is not known", where: "Changed where", noBefore: "Nothing, or not known",
  namesOff: "Not shown: names are off in Catalog", nobody: (tool: string) => `No person. Seen in ${tool}`,
  noGlue: "None of the tools in your menu keeps a week’s list of what broke.",
  unclear: "Not known which", programs: "Programs",
  noCosts: `${LEDGER_NAME} is not in your menu.`,
  older: (name: string) => (name.includes(" and ") ? `These versions of ${name} do not send it yet.` : `This version of ${name} does not send it yet.`),
  failed: (name: string) => `${name} did not answer.`,
} as const;
/** The page's three lists. */
export type Kind = keyof typeof W.kinds;
/** The same, in the order they are drawn. */
export const KINDS = Object.keys(W.kinds) as Kind[];
