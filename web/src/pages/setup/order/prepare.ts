import { getJson, postJson } from "@/lib/api";
import { toolApi, type ToolView } from "@/lib/tool-page";
import { connectApi, type ConnectReply } from "@/pages/first-run/connect-api";
import type { StepReply } from "@/pages/first-run/FirstRun";
import { CONNECT_STEP, stepUrl } from "@/pages/first-run/state";
import { MAY, CONFIRM, REGION } from "@/pages/setup/tools/modes";
import type { Offer } from "@/pages/setup/tools/state";
import { inNew, NEW_ACCOUNT, readNew } from "@/pages/sign-in/new-account";

// The level and the region were confirmed before the tool was installed. Its own step still starts with those two questions: they are answered
// here with what was confirmed, through the same requests as its pages send, so the person starts at "Confirm on AWS". Nothing here reaches AWS.

/** What was confirmed for a tool under "Check your choices". */
export interface Want { level: string; region: string }

/** Answers a tool's own first questions with what was confirmed. It throws the tool's words when one is refused. */
export async function prepare(tool: Offer, want: Want): Promise<void> {
  await (tool.step === CONNECT_STEP ? s3(tool, want) : other(tool, want));
}

const EARLY = ["intro", "which", "signup", "details"];
/** Amazon S3's step (first-run/connect-api.ts), up to "Confirm on AWS". */
async function s3(tool: Offer, { region, level }: Want) {
  const api = connectApi({ tool: tool.id, id: tool.step }, () => null);
  const act = async (...a: Parameters<typeof api.act>): Promise<ConnectReply> => {
    const r = await api.act(...a), wrong = r.error ?? Object.values(r.fieldErrors)[0];
    if (wrong) throw new Error(wrong);
    return r;
  };
  const r = await api.read();
  // Past the setup file, or refused as another account's: that page is the person's to answer.
  if (r.step.state === "done" || r.otherAccount || r.state.returned || !(EARLY.includes(r.state.page) || (r.state.page === "aws" && (r.state.region !== region || (r.state.level ?? "") !== level)))) return;
  if (r.state.page === "aws") await act("go", { page: "details" });
  else await act("choose", { path: await getJson(NEW_ACCOUNT).then((n) => inNew(readNew(n)), () => false) ? "new" : "have" });
  await act("details", { region, ...(level ? { level } : {}) });
}

/** Any other tool's turn-on step, page by page, going back where the tool holds another answer than the confirmed one. */
async function other(tool: Offer, want: Want) {
  const url = stepUrl({ tool: tool.id, id: tool.step });
  const own = tool.page ? await getJson<ToolView>(toolApi(tool.id)) : null;
  if (own?.other_account || (own?.state?.first && own.state.step > 5)) return;
  let r = await getJson<StepReply>(url);
  for (let n = 0; n < 8; n++) {   // three pages, there and back; more is a tool that does not go on
    const v = r.answer?.view, m = v?.mode;
    if (r.step.state === "done" || r.other_account || !v || (m !== MAY && m !== REGION && m !== CONFIRM)) return;
    if (v.error) throw new Error(v.error);
    const set = v.values ?? {}, first = Object.fromEntries((v.fields ?? []).filter((f) => f.default).map((f) => [f.key, f.default as string]));
    const level = !set.level || set.level === want.level;
    if (m === CONFIRM && level && (!set.region || set.region === want.region)) return;
    if (m === CONFIRM) {
      r = await postJson<StepReply>(url, { action: "back", input: {} });
      if (!level) r = await postJson<StepReply>(url, { action: "back", input: {} });
    } else r = await postJson<StepReply>(url, { action: "continue", input: { ...first, ...set, ...(m === MAY ? { level: want.level } : { region: want.region }) } });
  }
  throw new Error(r.answer?.view.error || `${tool.name}: ${r.answer?.view.heading ?? tool.step}`);
}
