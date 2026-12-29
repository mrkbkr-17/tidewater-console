// A fetch stand-in with fixed answers, for the tests of the console's pages.
import { vi } from "vitest";
import { freshPage } from "@/lib/api";

export interface Call { url: string; method: string; body: unknown }
export type Answer = unknown | ((url: string, body: unknown) => { status?: number; body: unknown });

export const ADMIN_ME = {
  person: { id: "robin", name: "Robin" }, roles: ["tidewater_admin"], team_role: "tidewater_admin", environment: { name: "Lab", is_prod: false },
  identity: "sample", signed_in: true, sample: false, product: { name: "Tidewater" },
};

/** Fixed answers by "METHOD path-start"; GETs may leave out "GET ". Records every call. */
export function mockApi(answers: Record<string, Answer>): Call[] {
  freshPage();
  const calls: Call[] = [];
  const all: Record<string, Answer> = {
    "/api/v1/me": ADMIN_ME, ...answers,
  };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method || "GET";
    const body = init?.body instanceof Blob ? init.body : init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method, body });
    const keys = Object.keys(all).sort((a, b) => b.length - a.length);
    const key = keys.find((k) => {
      const [m, p] = k.includes(" ") ? k.split(" ") : ["GET", k];
      return m === method && (url === p || url.startsWith(p + "?") || url.startsWith(p));
    });
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
    if (!key) return json({ error: "not found" }, 404);
    const a = all[key];
    if (typeof a === "function") { const r = a(url, body); return json(r.body, r.status ?? 200); }
    return json(a);
  }));
  return calls;
}
