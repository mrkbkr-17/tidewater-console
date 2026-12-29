import { ApiError, getJson, postJson } from "@/lib/api";
import { awsStacksUrl } from "@/lib/plugins";
import { obj, textIn, wordIn } from "@/lib/shape";
import { isAccount } from "@/pages/sign-in/state";
import { readLeft, readOther, type LeftStack, type OtherAccount } from "@/pages/setup/tools/state";
import { OLD_STACK, type Page, type Path } from "./connect-words";
import { stepUrl, type Step } from "./state";

export { CONNECT_STEP } from "./state";

// Connect AWS in one visit, the step the pages are built to (its contract, part B, and
// tidewater_console/tool_steps/connect_step.py): step `aws-connect` under the first run's tool steps, with its state and its
// actions. Everything the pages say to the server is here.

/** One result of the connection test: yes, no, or null for one that could not be tried yet; with one sentence, and on a no the
 *  tool's own heading for it. */
export interface Check { ok: boolean | null; words?: string; title?: string }
/** Where the step stands, as the server keeps it. */
export interface ConnectState {
  page: Page; path: Path; region: string; /** What the tool may do, as chosen before; "" when it was never said. */ level?: string;
  /** AWS's page for uploading the setup file; "" from a tool that does not say one. */ upload: string;
  /** What AWS sent back (or the person pasted), as the step read it: where the stack is and the stack's name. Never the value
   *  itself; the account number of a pasted one only once it matched ("" until then). */
  returned: { account: string; region: string; stack: string } | null;
  /** The value came from the paste box, not AWS's link. */ pasted: boolean;
  checks: Check[] | null;
  /** AWS's exact answer when the test failed. */ aws_answer: string;
  /** "Use a different account" was chosen: the note on the AWS page. */ other: boolean;
  /** AWS's value names the account entered, or typed beside it: nothing is asked. */ account_checked: boolean;
}
/** One answer of the server: the step, its state, and what was refused or is left over in AWS. */
export interface ConnectReply { step: { tool: string; id: string; state: Step["state"]; made: string[] }; state: ConnectState;
  /** After `link`: AWS's page to open. */ open?: string;
  /** A refusal in plain words, and per field. */ error?: string; fieldErrors: Record<string, string>;
  /** Another account than the one wanted: nothing was kept. */ otherAccount?: OtherAccount;
  /** The stack made in an account that is not wanted, until setup is over. */ leftStack?: LeftStack;
  /** The setup was done in another account than the new one: refused. */ inMain?: boolean }
export type Action = "go" | "back" | "choose" | "details" | "link" | "returned" | "other" | "test" | "finish";

const PAGES = ["intro", "which", "signup", "details", "aws", "confirm", "paste", "done"];
const text = (v: unknown) => textIn(v, { trim: false });
/** AWS's own page for making a stack, and nothing else, is where the setup file is uploaded. */
export const uploadPage = (v: unknown) => awsStacksUrl(v) ?? "";
const stackName = (v: unknown) => (typeof v === "string" && /^[A-Za-z][A-Za-z0-9-]{0,127}$/.test(v) ? v : OLD_STACK);

/** The server's answer, read with care: a part it left out or got wrong is the empty start, never a crash. */
export function readReply(raw: unknown, step: { tool: string; id: string }): ConnectReply {
  const doc = obj(raw), s = obj(doc.state), said = obj(doc.step) as Partial<ConnectReply["step"]>, back = obj(s.returned);
  const checks = Array.isArray(s.checks) ? s.checks.filter((c) => c && typeof c === "object")
    .map((c: Record<string, unknown>) => ({ ok: c.ok === true ? true : c.ok === null ? null : false, words: wordIn(c.words), title: wordIn(c.title) })) : null;
  const wrong = Object.fromEntries(Object.entries(obj(doc.field_errors)).filter(([, v]) => typeof v === "string")) as Record<string, string>;
  return {
    step: { tool: step.tool, id: step.id, state: said.state ?? "pending", made: Array.isArray(said.made) ? said.made : [] },
    state: {
      page: (PAGES.includes(text(s.page)) ? s.page : "intro") as Page,
      path: (["have", "new", "none"].includes(text(s.path)) ? s.path : "have") as Path,
      region: text(s.region), ...(text(s.level) ? { level: text(s.level) } : {}),
      upload: uploadPage(s.upload),
      returned: s.returned && typeof s.returned === "object" && text(back.region)
        ? { account: isAccount(text(back.account)) ? text(back.account) : "", region: text(back.region), stack: stackName(back.stack) } : null,
      pasted: s.pasted === true,
      checks: checks?.length ? checks : null, aws_answer: text(s.aws_answer), other: s.other === true, account_checked: s.account_checked === true,
    },
    open: text(doc.open) || undefined,
    error: text(doc.error) || undefined, fieldErrors: wrong,
    otherAccount: readOther(doc.other_account), leftStack: readLeft(doc.left_stack),
    inMain: doc.in_main === true || undefined,
  };
}

/** What the pages ask of the server. The tests put a stand-in in its place (connect-stand-in.ts). */
export interface ConnectApi { /** The setup file, as a download. */ fileUrl: string; read(): Promise<ConnectReply>; act(action: Action, input?: Record<string, string>): Promise<ConnectReply> }

/** The step on the console's server. A refusal that comes as a failed request reads the same as one in the answer. */
export function connectApi(step: { tool: string; id: string }, last: () => ConnectReply | null): ConnectApi {
  const url = stepUrl(step);
  return {
    fileUrl: `${url}/file`,
    read: async () => readReply(await getJson(url), step),
    act: async (action, input = {}) => {
      try {
        return readReply(await postJson(url, { action, input }), step);
      } catch (e) {
        const was = last();
        if (!(e instanceof ApiError) || e.status < 400 || e.status >= 500 || e.status === 401 || !was) throw e;
        return { ...was, open: undefined, otherAccount: undefined, error: e.message, fieldErrors: e.fields };
      }
    },
  };
}
