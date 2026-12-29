import type { Answer } from "@/components/blocks/ops-testkit";
import { ACCOUNT, standIn, TOOL } from "@/pages/first-run/connect-stand-in";

// A stand-in for the server's half of the tools part (tidewater_console/tool_steps): what was chosen, the account number entered,
// and Amazon EC2's own step in three short pages. Made-up values only; nothing here reaches AWS or anything else.

/** The addresses the stand-in answers. */
export const EC2 = "/api/v1/setup/steps/ec2/turn-on", TOOLS = "/api/v1/setup/tools";
/** Another account than the one entered. */
export const OTHER = "7777" + "8888" + "9999";   // made up

/** EC2's setup file, made up: other choices make another one. */
export const ec2File = (level: string, region: string) => JSON.stringify({ Description: `Made up, ${region}`, Parameters: { Level: { Default: level } }, Resources: { Role: { Type: "AWS::IAM::Role" } } }, null, 1) + "\n";

/** For tests: a made-up server for the tools part of the first setup. Nothing in the console itself uses it. */
export function toolsStandIn(opts: { picked?: string[] | null; on?: string[]; entered?: string | null; /** A server from before. */ old?: boolean; /** The first setup was over before. */ over?: boolean;
  /** EC2 ends in a page without a mode. */ plain?: boolean; /** EC2 has no page of its own, so its file comes from the details. */ noPage?: boolean; /** EC2's details hold no whole file. */ noFile?: boolean; /** AWS does not let EC2 in yet. */ refuse?: boolean; s3?: Parameters<typeof standIn>[0]; /** The account EC2's step finds. */ found?: string; /** The tools installed, by id. */ installed?: string[]; /** More tools with a step like EC2's, on or not: only listed here. */ more?: [id: string, name: string][] } = {}) {
  const box = { picked: opts.picked ?? null, on: new Set(opts.on), number: opts.entered === undefined ? ACCOUNT : opts.entered, page: "setup-may", level: "basic", region: "us-east-1", /** Another account came back. */ refused: false,
    /** EC2's own page (tool_steps/tool_page.py): where its setup stands. */ own: { begun: false, first: false, change: false, step: 1, level: "", path: "", region: "", got: false, pasted: false, matched: false, tries: [] as unknown[], done: false, back: false, checks: null as unknown } };
  const s3 = standIn({ ...opts.s3, entered: () => box.number });
  const isOn = (id: string) => box.on.has(id) || (id === TOOL && s3.box.done);
  /** As EC2 sends it: a few lines, then the file for what was picked, whole. */
  const file = () => ec2File(box.level, box.region);
  const ec2 = (more: Record<string, unknown> = {}) => {
    const state = isOn("ec2") ? "done" : "pending";
    const view = state === "done" ? { heading: "Amazon EC2 is on", lead: "It sees 3 servers.", values: { account: box.number ?? ACCOUNT } } : {
      "setup-may": { mode: "setup-may", heading: "What Tidewater may do with your servers", lead: "Nothing is created until you confirm on AWS’s own page.",
        continue_label: "Next: choose a region", details: "The exact rules", values: { level: "basic" },
        fields: [{ key: "level", label: "What it may do", kind: "choice", required: true, default: "basic", options: [{ value: "look", label: "View" }, { value: "basic", label: "Operate" }] }],
        items: [{ label: "View", text: "It can change nothing." }, { label: "Operate", text: "Also on and off times." },
          { label: "What it can’t do", text: "Touch the rest of your account." }, { label: "What it costs", text: "Tidewater itself is free.", cost: "Nothing" }] },
      "setup-region": { mode: "setup-region", heading: "Which region should hold Tidewater’s role?", lead: "It still sees your servers in every region.", continue_label: "Next: confirm on AWS",
        fields: [{ key: "region", label: "Region", kind: "choice", required: true, default: "us-east-1", help: "If you’re not sure, keep this one.",
          options: [{ value: "us-east-1", label: "US East (N. Virginia), us-east-1" }, { value: "us-west-2", label: "US West (Oregon), us-west-2" }] }], values: {} },
      "setup-confirm": { mode: "setup-confirm", heading: "Confirm on AWS", lead: "AWS shows you what is added before you agree.",
        details: opts.noFile ? "The setup file" : `Region ${box.region}. Level: ${box.level}.\nThe setup file (tidewater-ec2-setup.json), written for this computer:\n\n${file()}`,
        link: { label: "Open AWS", url: "https://us-east-1.console.aws.amazon.com/cloudformation/home?region=us-east-1#/stacks/create/template?stackName=tidewater-ec2" },
        items: [{ label: "1. Save the setup file", text: "Copy the text under Details into a file named tidewater-ec2-setup.json." }, { label: "2. Press Open AWS", text: "It opens in a new tab." }], note: "To undo: delete the stack named tidewater-ec2.", values: { level: box.level, region: box.region } },
      plain: { heading: "Which warehouse", lead: "There are two." },
    }[box.page];
    return { body: { step: { tool: "ec2", id: "turn-on", state, made: [] }, answer: { status: state === "done" ? "done" : "waiting", made: [], view }, ...more } };
  };
  const found = () => opts.found ?? ACCOUNT;
  const other = () => !!box.number && box.own.back && found() !== box.number;
  const own = (more: Record<string, unknown> = {}) => ({ body: { tool: "ec2", runs: true, page: { on: isOn("ec2"), name: "Amazon EC2", things: "servers", shows: "Servers.", levels: [], stack: "tidewater-ec2", file: "tidewater-ec2-setup.json", region: { question: "", lead: "" },
    does: { can: [], cannot: [], made: [], monthly: "Nothing", undo: "To undo it, delete the stack tidewater-ec2 in AWS.", rules: "" } },
    state: { ...box.own, ...(box.own.step === 6 && (box.number || box.own.matched) ? { account_checked: true } : {}), ...(box.own.back && (box.own.matched || !box.own.pasted) ? { account: found() } : {}), ...(box.number ? {} : { type_account: true }) },
    ...(box.refused ? { other_account: { ...(box.number ?? typed ? { entered: box.number ?? typed } : {}), ...(box.own.pasted ? {} : { connected: found() }) } } : {}), ...more } });
  let typed: string | null = null;   // beside a pasted value, when no number was entered
  /** AWS's link, or the box to paste in: the value is here, or refused as another account's. */
  const cameBack = () => { box.own.back = true; Object.assign(box.own, { pasted: false, matched: false }); typed = null; box.refused = other(); Object.assign(box.own, box.refused ? { back: false, step: 5 } : { step: 6 }); };
  const ownPress = (_u: string, b: unknown) => {
    const { action, input } = b as { action: string; input: Record<string, string> };
    box.refused = false;
    if (action === "first") Object.assign(box.own, { begun: true, first: true, step: 5, got: box.own.got && input.level === box.own.level && input.region === box.own.region, level: input.level, region: input.region });
    else if (action === "go") box.own.step = Number(input.step);
    else if (action === "open") return own({ open: "https://us-east-1.console.aws.amazon.com/cloudformation/home?region=us-east-1#/stacks/create/template?stackName=tidewater-ec2" });
    else if (action === "returned") {
      if (!box.number && !input.account) return { status: 422, body: { error: "Type all twelve digits.", fields: { account: "Type all twelve digits." } } };
      cameBack();
      Object.assign(box.own, { pasted: true, matched: !box.number && input.account === found() });
      if (!box.number && !box.own.matched) { typed = input.account; box.refused = true; Object.assign(box.own, { back: false, step: 5 }); }
    } else if (action === "other") { box.refused = true; Object.assign(box.own, { back: false, step: 5, got: false }); typed = null; }
    else if (action === "connect") {
      if (!box.number && !box.own.matched && input.account !== found()) return { status: 409, body: { error: "This page is out of date, so nothing was tested. Reload the page." } };
      Object.assign(box.own, { step: 7, matched: true });
      if (opts.refuse) box.own.checks = [{ ok: false, title: "AWS did not let Tidewater in yet.", text: "Nothing is lost.", exact: "" }];
      else { box.own.done = true; box.on.add("ec2"); }
    }
    return own();
  };
  /** What the server works out: the first chosen tool that is not on, and whether this part is still open. */
  const chosen = () => ({ picked: box.picked, next: box.picked?.find((id) => !isOn(id)) ?? null,
    first_setup: opts.over ? false : box.picked ? box.picked.some((id) => !isOn(id)) : !isOn("ec2") && !isOn(TOOL) });
  const use = (b: unknown, refused?: string) => {
    const { account } = b as { account: string };
    if (account !== refused) return { status: 409, body: { error: "This page is out of date, so the number was not changed. Reload the page." } };
    box.number = account;
    return { body: { number: account } };
  };
  const step = (id: string, name: string) => ({ id, name, label: name, menu: name, tabs: [], request_types: [], setup_page: id !== "catalog" && !(id === "ec2" && opts.noPage), setup_steps: id === "catalog" ? [] : [{ id: id === TOOL ? "aws-connect" : "turn-on", title: name }] });
  const tools = [step("ec2", "EC2"), step(TOOL, "S3"), step("catalog", "Catalog"), ...(opts.more ?? []).map(([id, name]) => step(id, name))].filter((p) => opts.installed?.includes(p.id) ?? true);
  const answers: Record<string, Answer> = {
    ...s3.answers,
    "/api/v1/signin-choice": { choice: "local", first_setup: false },
    "/api/v1/setup/aws-account": () => ({ body: { number: box.number } }),
    "POST /api/v1/setup/aws-account": (_u: string, b: unknown) => { box.number = (b as { number: string }).number; return { body: { number: box.number } }; },
    "/api/v1/plugins": { plugins: tools, registered: tools.map(({ id, name }) => ({ id, name, state: "answering" })) },
    [TOOLS]: () => ({ body: { tools: { [TOOL]: { on: isOn(TOOL), name: "S3" }, ec2: { on: isOn("ec2"), name: "EC2" }, ...Object.fromEntries((opts.more ?? []).map(([id, name]) => [id, { on: isOn(id), name }])) }, runs: [], ...(opts.old ? {} : chosen()) } }),
    [`POST ${TOOLS}`]: (_u: string, b: unknown) => { box.picked = (b as { picked: string[] }).picked; return { body: chosen() }; },
    // "Use ... instead": only the account that was refused last, and nothing is connected (tool_steps/account_check.py).
    [`POST ${TOOLS}/ec2/use-account`]: (_u: string, b: unknown) => use(b, opts.found), [`POST ${TOOLS}/${TOOL}/use-account`]: (_u: string, b: unknown) => use(b, ACCOUNT),
    [`${TOOLS}/ec2`]: () => own(), [`POST ${TOOLS}/ec2`]: ownPress,
    [`${TOOLS}/ec2/file`]: () => { box.own.got = true; return { body: { made: "up", level: box.own.level, region: box.own.region } }; },
    [EC2]: () => ec2(),
    [`POST ${EC2}`]: (_u: string, b: unknown) => {
      const { action, input } = b as { action: string; input: Record<string, string> };
      box.level = input.level ?? box.level;
      box.region = input.region ?? box.region;
      const pages = ["setup-may", "setup-region", "setup-confirm"], at = pages.indexOf(box.page);
      if (action === "back") box.page = pages[Math.max(0, at - 1)];
      else if (at === 2 && opts.found && box.number && opts.found !== box.number) return ec2({ other_account: { entered: box.number, connected: opts.found } });
      else if (at === 2 && opts.plain) box.page = "plain";
      else if (at === 2 || at < 0) box.on.add("ec2");
      else box.page = pages[at + 1];
      return ec2();
    },
  };
  return { box, s3: s3.box, answers, cameBack };
}
