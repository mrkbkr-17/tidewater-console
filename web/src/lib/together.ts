import { answered, getJson, READ_SECONDS } from "./api";
import { onWake } from "./wake";

// Pages of many tools at once. A browser sends a server six requests at a time: with
// twenty tools, six slow ones held Home's other cards, Needs you and even the next page opened until they gave up. So the
// first two reads go as they always did, and those asked beside them share one request, which brings each
// answer as soon as its tool gives it. Whatever that request does not bring (an older console, a dropped line, a sign-in
// that ended) is asked for on its own, where every failure already has its words.

/** Reads on requests of their own at the same time; those beyond go together. */
export const ALONE = 2;
/** How long reads are gathered, in ms, and how many and how long an address one request takes. */
export const GATHER = 10, MOST = 50, LONGEST = 6_000;
const PLUGINS = "/api/v1/plugins/";

interface Job { path: string; signal?: AbortSignal; done: (r: Response | null) => void }
let alone = 0;
let queue: Job[] = [];

/** One tool's page, like getJson; `path` is its /api/v1/plugins/ address. */
export async function getTogether<T>(path: string, signal?: AbortSignal): Promise<T> {
  if (alone >= ALONE || queue.length) {
    const r = await new Promise<Response | null>((done) => {
      queue.push({ path, signal, done });
      if (queue.length === 1) setTimeout(flush, GATHER);
    });
    if (r) return answered<T>(r, path);
  }
  alone++;
  try { return await getJson<T>(path, signal); } finally { alone--; }
}

const askFor = (j: Job) => "ask=" + encodeURIComponent(j.path.slice(PLUGINS.length));

function flush(): void {
  const jobs = queue;
  queue = [];
  let batch: Job[] = [], long = 0;
  for (const j of jobs) {
    const more = askFor(j).length + 1;
    if (batch.length === MOST || (batch.length && long + more > LONGEST)) { void send(batch); batch = []; long = 0; }
    batch.push(j);
    long += more;
  }
  void send(batch);
}

async function send(jobs: Job[]): Promise<void> {
  const left = new Set(jobs);
  const give = (j: Job, r: Response | null) => { if (left.delete(j)) j.done(r); };
  let woken = false;
  if (jobs.length > 1) {
    const stop = new AbortController();
    // The tab came back from a sleep: the line may be dead, so what is still missing is asked for together once more.
    const awake = onWake(() => { woken = true; stop.abort(); });
    const timer = setTimeout(() => stop.abort(), READ_SECONDS * 1000);
    // The page was left: a read nobody waits for is given up, and the request with the last of them.
    const dropped = () => { for (const j of left) if (j.signal?.aborted) give(j, null); if (!left.size) stop.abort(); };
    for (const j of jobs) j.signal?.addEventListener("abort", dropped);
    dropped();
    try {
      const r = await fetch(PLUGINS + "pages?" + jobs.map(askFor).join("&"), { credentials: "same-origin", headers: { Accept: "application/x-ndjson" }, signal: stop.signal });
      if (r.ok && r.body) await lines(r.body, (line) => {
        const { n, status, body } = JSON.parse(line) as { n: number; status: number; body: unknown };
        if (jobs[n]) give(jobs[n], new Response(JSON.stringify(body), { status }));
      });
    } catch { /* what did not come is asked for on its own, below */ } finally {
      clearTimeout(timer);
      awake();
      for (const j of jobs) j.signal?.removeEventListener("abort", dropped);
    }
  }
  if (woken && left.size) return send([...left]);
  for (const j of [...left]) give(j, null);
}

async function lines(body: ReadableStream<Uint8Array>, each: (line: string) => void): Promise<void> {
  const reader = body.getReader(), text = new TextDecoder();
  let rest = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    const parts = (rest + text.decode(value, { stream: true })).split("\n");
    rest = parts.pop()!;
    for (const p of parts) if (p) each(p);
  }
}
