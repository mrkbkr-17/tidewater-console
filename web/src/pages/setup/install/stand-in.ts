import type { InstallTool, ToolInstall } from "./state";

// A stand-in for the server's answer (GET and POST /api/v1/setup/tool-install) and the helper behind it, for the tests and the pictures of these
// pages. Made-up values only. Nothing here installs anything. Its owner moves it on: `set` is what the helper writes in its state file.

/** The three made-up tools. */
export const TOOLS: InstallTool[] = [["s3", "Amazon S3"], ["ec2", "Amazon EC2"], ["redshift", "Amazon Redshift"]]
  .map(([id, name]) => ({ id, name, package: `tidewater-${id}`, state: "available", reason: null, detail: "" }));

/** The server and the helper in one. */
export class StandIn {
  now: ToolInstall;
  /** The console restarts: nothing answers. */
  down = false;
  /** The next start is answered with this, and nothing happens. */
  refuse: { status: number; body: object } | null = null;
  /** Each start's tools. */
  starts: string[][] = [];
  constructor(tools: Record<string, Partial<InstallTool>> = {}, rest: Partial<ToolInstall> = {}, offered = 3) {
    this.now = { here: true, running: false, tools: TOOLS.slice(0, offered).map((t) => ({ ...t, ...tools[t.id] })), ...rest };
  }
  set(tools: Record<string, Partial<InstallTool>>, running = this.now.running) {
    this.now = { ...this.now, running, tools: this.now.tools.map((t) => ({ ...t, ...tools[t.id] })) };
  }
  /** In the place of fetch. */
  answer = async (url: string, init?: RequestInit): Promise<Response> => {
    if (this.down) throw new TypeError("Failed to fetch");
    const say = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (!url.endsWith("/api/v1/setup/tool-install")) return say(200, {});
    if (init?.method !== "POST") return say(200, this.now);
    const { tools } = JSON.parse(String(init.body)) as { tools: string[] };
    this.starts.push(tools);
    if (this.refuse) return say(this.refuse.status, this.refuse.body);
    if (this.now.running) return say(409, { why: "busy" });
    this.set(Object.fromEntries(tools.map((id, n) => [id, { state: n ? "waiting" : "installing", reason: null, detail: "" }])), true);
    return say(202, this.now);
  };
}
