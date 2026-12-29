// A made-up tool for the browser tests: "Pumps (test)" speaks contract v1 like Lamps, but fails on purpose so the
// console's plain failure messages can be seen in a browser. Nothing here reaches a cloud. Started by
// playwright.config.ts; it registers itself in the console's plug-ins folder once it listens.
//   E2E_STUB_PORT     where it listens
//   E2E_PLUGINS_DIR   the console's plug-ins folder (TIDEWATER_CONSOLE_PLUGINS_DIR)
// POST /control/down makes every /v1/ call hang up without an answer (a tool that stopped answering); /control/up
// brings it back. GET /control/health answers while it is down too. POST /control/answers {"POST /v1/apply": [502, {...}]} gives
// these answers instead of the tool's own until the next one ({} for none): refusals.spec.ts.
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const port = Number(process.env.E2E_STUB_PORT || 21196);
const folder = process.env.E2E_PLUGINS_DIR;
if (!folder) throw new Error("E2E_PLUGINS_DIR is not set");
const base = `http://127.0.0.1:${port}`;
let down = false;
// Keep discovery healthy while the page itself fails.
let pageFault = "";
let answers = {};

const pumps = { north: { name: "North pump", running: true }, south: { name: "South pump", running: false } };

const manifest = {
  contract: "v1", id: "pumps", name: "Pumps (test)", version: "0.0.1", section: { label: "Pumps" }, base_url: base,
  tabs: [
    { key: "pumps", label: "Pumps", who: ["everyone"], page: { kind: "list", source: "/v1/pages/pumps" } },
    { key: "pump-health", label: "Pump health", who: ["tidewater_admin"], page: { kind: "summary", source: "/v1/pages/health" } },
  ],
};

function list() {
  return { contract: "v1", kind: "list", title: "Pumps", line: "Made-up pumps that fail on purpose.", empty: "No pumps.",
    rows: Object.entries(pumps).map(([k, p]) => ({ key: k, title: p.name, status: p.running ? "Running" : "Stopped",
      tone: p.running ? "ok" : "attention", open: `/v1/pages/pumps/${k}` })) };
}

function detail(k) {
  const p = pumps[k];
  const plan = (action) => ({ action, pump: k });
  return { contract: "v1", kind: "detail", title: p.name, status: p.running ? "Running" : "Stopped",
    facts: [{ label: "Pump", value: k }],
    actions: [
      { key: "restart", label: "Restart", plan: plan("restart"), primary: true },
      { key: "flush", label: "Flush", plan: plan("flush") },
      { key: "drain", label: "Drain", plan: plan("drain") },
      { key: "seal", label: "Seal", plan: plan("seal") },
    ] };
}

function planFor(body) {
  if (!pumps[body.pump]) return [404, { message: "No such pump." }];
  if (body.action === "drain")
    return [500, { message: "Traceback (most recent call last): File \"pumps.py\", line 12, in drain KeyError: 'valve'" }];
  if (body.action === "seal") return [422, { message: "The pump is running; stop it first." }];
  return [200, { status: "planned", plan: body, summary: `${body.action} the ${body.pump} pump`, confirm_name: null }];
}

function applyFor(body) {
  const p = body.plan || {};
  if (p.action === "restart")
    return [200, { status: "failed", result: { calls: [{ operation: "RestartPump", ok: false, error: "AccessDenied" }] } }];
  if (p.action === "flush")
    return [200, { status: "failed", result: { calls: [{ operation: "OpenValve", ok: true },
      { operation: "FlushPump", ok: false, error: "InternalFailure" }] } }];
  return [422, { message: "Not a plan this tool made." }];
}

function send(res, status, doc) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(doc));
}

createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => { raw += c; });
  req.on("end", () => {
    const url = req.url || "/";
    if (url.startsWith("/control/page/") && req.method === "POST") {
      pageFault = url.slice("/control/page/".length);
      return send(res, 200, { pageFault });
    }
    if (url === "/control/answers" && req.method === "POST") { answers = raw ? JSON.parse(raw) : {}; return send(res, 200, answers); }
    if (url === "/control/down" && req.method === "POST") { down = true; return send(res, 200, { down }); }
    if (url === "/control/up" && req.method === "POST") { down = false; return send(res, 200, { down }); }
    if (url === "/control/health") return send(res, 200, { ok: true, down });
    if (down) return req.socket.destroy();
    const told = answers[`${req.method} ${url.split("?")[0]}`];
    if (told) return send(res, ...told);
    const body = raw ? JSON.parse(raw) : {};
    if (url === "/v1/plugin.json") return send(res, 200, manifest);
    if (url === "/v1/health") return send(res, 200, { ok: true });
    if (url === "/v1/status") return send(res, 200, { tone: "ok", line: "Both pumps answer.", numbers: [] });
    if (url === "/v1/needs") return send(res, 200, { items: [] });
    if (url === "/v1/agents") return send(res, 200, { agents: [] });
    if (url === "/v1/pages/pumps") {
      switch (pageFault) {
        case "down": return req.socket.destroy();
        case "slow": return; // The console closes the socket at its deadline.
        case "json": return res.end("{");
        case "refused": return send(res, 401, {});
        case "huge": return send(res, 200, { ...list(), line: "x".repeat(2_100_000) });
        case "links": return send(res, 200, { ...list(), links: [{ label: "Outside", open: "/v1/pages/../status" }] });
        default: return send(res, 200, list());
      }
    }
    const m = url.match(/^\/v1\/pages\/pumps\/([a-z]+)$/);
    if (m && pumps[m[1]]) return send(res, 200, detail(m[1]));
    if (url === "/v1/pages/health") return send(res, 503, { message: "upstream connect error or disconnect/reset before headers" });
    if (url === "/v1/plan" && req.method === "POST") return send(res, ...planFor(body));
    if (url === "/v1/apply" && req.method === "POST") return send(res, ...applyFor(body));
    return send(res, 404, { message: "no such page" });
  });
}).listen(port, "127.0.0.1", () => {
  mkdirSync(folder, { recursive: true });
  const token = join(folder, ".pumps.token");
  writeFileSync(token, randomBytes(32).toString("base64url") + "\n", { mode: 0o600 });
  chmodSync(token, 0o600);
  const tmp = join(folder, ".pumps.json.tmp");
  writeFileSync(tmp, JSON.stringify({ id: "pumps", base_url: base, manifest: "/v1/plugin.json", token_file: token }));
  renameSync(tmp, join(folder, "pumps.json"));
  console.log(`pumps stub on ${base}`);
});
