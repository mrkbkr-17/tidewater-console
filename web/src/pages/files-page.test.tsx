import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt } from "@/components/blocks/ops-testkit";
import { folderAt, sizeWords } from "@/components/blocks/files-view";
import { AGAIN_MS, forgetUploads } from "@/lib/uploads";

// The page kind "files" (docs/console-plugins.md section 4, "Files"), with a made-up tool, Canal, and a made-up bucket.

beforeEach(() => { forgetUploads(); AGAIN_MS.splice(0, 3, 1, 1, 1); });
afterEach(() => { cleanup(); forgetUploads(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const TOOL = {
  id: "canal", name: "Canal", version: "1.0.0", answering: true, section: { label: "Canal" },
  tabs: [{ key: "logs", label: "Logs", kind: "list", source: "/v1/pages/logs" }], request_types: [], agents: [], now_checks: [],
};
const LOGS = { contract: "v1", kind: "list", title: "Logs", empty: "None.",
  rows: [{ key: "files", title: "Canal logs", status: "Files", tone: "ok", open: "/v1/pages/logs/files" }] };
const UPLOAD = { on: true, label: "Upload", line: "Pick files, or drop them here.", start: "/v1/files/upload/start", part: "/v1/files/upload/part",
  finish: "/v1/files/upload/finish", stop: "/v1/files/upload/stop", part_bytes: 4, max_bytes: 100, sum_header: "X-Tidewater-Sha256" };
const PAGE = { contract: "v1", kind: "files", title: "Files in canal-logs", bucket: "canal-logs", region: "us-east-1", prefix: "", line: "1 folder, 1 file",
  sign_in: { state: "example", line: "Made-up files." }, example: true, empty: "No files here.", upload: UPLOAD,
  rows: [{ key: "old/", title: "old", status: "folder", tone: "idle", open: "/v1/pages/logs/files?prefix=old/" },
    { key: "level.csv", title: "level.csv", status: "12 KB", tone: "ok", file: true }],
  download: { label: "Download", address: "/v1/files/download", seconds: 60 },
  commands: { label: "Use commands instead", facts: [{ label: "Copy a file down", value: "aws s3 cp made-up", copy: true }] },
  drive: { label: "Open as a drive", line: "Still being tested." }, note: "Uploads pass through this service.", not_yet: "No delete yet." };
const INSIDE = { ...PAGE, prefix: "old/", line: "1 file in old", rows: [{ key: "..", title: "Up one folder", status: "folder", tone: "idle", open: "/v1/pages/logs/files?prefix=" },
  { key: "old/2025.csv", title: "2025.csv", status: "1 KB", tone: "ok", file: true }] };
const F = "/api/v1/plugins/canal/files";
const started = (size: number, more = {}) => ({ body: { status: "started", upload: "u1", key: "a.txt", part_bytes: 4, parts: Math.ceil(size / 4), size, replace: false, ...more } });

function world(more: Record<string, unknown> = {}, page: unknown = PAGE) {
  return mockApi({
    "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: null },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] },
    "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    "/api/v1/plugins/canal/pages/logs/files?prefix=old/": INSIDE,
    "/api/v1/plugins/canal/pages/logs/files": page, "/api/v1/plugins/canal/pages/logs": LOGS,
    [`PUT ${F}/upload/part`]: { status: "sent" }, [`POST ${F}/upload/stop`]: { status: "stopped" },
    [`POST ${F}/upload/finish`]: { status: "done", message: "a.txt is uploaded." }, ...more,
  });
}
async function card() {
  openAt("/p/canal/logs");
  await userEvent.click(await screen.findByRole("button", { name: /Canal logs/ }));
  return within(await screen.findByTestId("files"));
}
const pick = (...files: File[]) => fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files } });
const sent = <C extends { url: string; method: string }>(calls: C[], end: string) => calls.filter((c) => c.method !== "GET" && c.url.split("?")[0].endsWith(end));

describe("a files page", () => {
  it("draws the folder, the buttons, the folded commands, the drive card and the notes", async () => {
    world();
    const c = await card();
    expect(c.getByText("Example data")).toBeVisible();
    expect(c.getByRole("button", { name: "Upload" })).toBeEnabled();
    expect(c.getByRole("button", { name: "Download level.csv" })).toBeVisible();
    expect(c.queryByText("aws s3 cp made-up")).toBeNull();
    await userEvent.click(c.getByRole("button", { name: "Use commands instead" }));
    expect(c.getByText("aws s3 cp made-up")).toBeVisible();
    expect(c.queryByText(/Signed in to AWS/)).toBeNull();   // a real console claims no sign-in
    expect(c.getByText("Uploads pass through this service.")).toBeVisible();
  });

  it("opens a folder in its own place and comes back", async () => {
    world();
    const c = await card();
    await userEvent.click(c.getByRole("button", { name: /^old/ }));
    expect(await screen.findByRole("button", { name: "Download 2025.csv" })).toBeVisible();
    expect(screen.queryByRole("button", { name: /Up one folder/ })).toBeNull();
    await userEvent.click(within(screen.getByRole("navigation", { name: "Folder" })).getByRole("button", { name: "canal-logs" }));
    expect(await screen.findByRole("button", { name: "Download level.csv" })).toBeVisible();
  });

  it("shows size and day in columns, and finds a file by its name", async () => {
    world({}, { ...PAGE, rows: [...PAGE.rows, { key: "b.csv", title: "b.csv", status: "3 MB", tone: "ok", file: true, changed: new Date().toISOString() }] });
    const c = await card();
    expect(c.getByText("Changed")).toBeInTheDocument();
    expect(c.getByText("Today")).toBeInTheDocument();
    await userEvent.type(c.getByRole("searchbox", { name: "Find in this bucket" }), "LEVEL");
    expect(c.getByRole("button", { name: "Download level.csv" })).toBeVisible();
    expect(c.queryByRole("button", { name: "Download b.csv" })).toBeNull();
    await userEvent.type(c.getByRole("searchbox"), "x");
    expect(c.getByText("No names on this page match.")).toBeVisible();
  });

  it("says the drive is not out yet, with no download, and leads back", async () => {
    world();
    const c = await card();
    await userEvent.click(c.getByRole("button", { name: "Open as a drive" }));
    const d = within(await screen.findByTestId("files-drive"));
    expect(d.getByText("Not out yet")).toBeVisible();
    expect(d.getByText("Still being tested.")).toBeVisible();
    await userEvent.click(d.getByRole("button", { name: "Back to files" }));
    expect(await screen.findByRole("button", { name: "Upload" })).toBeVisible();
  });

  it("in sample mode shows a made-up AWS sign-in, and no Sign out that would do nothing", async () => {
    world({ "/api/v1/me": { ...ADMIN_ME, sample: true } });
    const c = await card();
    expect(await c.findByText(`Signed in to AWS as ${ADMIN_ME.person!.name}`)).toBeVisible();
    expect(c.queryByRole("button", { name: "Sign out of AWS" })).toBeNull();
  });

  it("keeps Upload off, with the tool's reason, for someone who may only read", async () => {
    const calls = world({}, { ...PAGE, upload: { ...UPLOAD, on: false, line: "Ask the bucket's owner for write access." } });
    const c = await card();
    expect(c.getByRole("button", { name: "Upload" })).toBeDisabled();
    expect(c.getByText("Ask the bucket's owner for write access.")).toBeVisible();
    expect(c.getByText("You can read, not add")).toBeVisible();
    expect(c.queryByTestId("drop")).toBeNull();
    fireEvent.drop(screen.getByTestId("files"), { dataTransfer: { types: ["Files"], files: [new File(["x"], "x")], items: [] } });
    expect(sent(calls, "/start")).toHaveLength(0);
  });

  it("sends a file in pieces, finishes it, and reads the list again", async () => {
    const calls = world({ [`POST ${F}/upload/start`]: () => started(10) });
    const c = await card();
    const reads = () => calls.filter((x) => x.url.includes("/pages/logs/files")).length;
    const before = reads();
    pick(new File(["0123456789"], "a.txt", { type: "text/plain" }));
    expect(await c.findByText("Uploaded")).toBeVisible();
    expect(sent(calls, "/start")[0]).toMatchObject({ body: { bucket: "canal-logs", key: "a.txt", size: 10, content_type: "text/plain", region: "us-east-1" } });
    const parts = sent(calls, "/part") as unknown as { url: string; body: Blob }[];
    expect(parts.map((p) => [new URLSearchParams(p.url.split("?")[1]).get("part"), p.body.size])).toEqual([["1", 4], ["2", 4], ["3", 2]]);
    expect(sent(calls, "/finish")[0]).toMatchObject({ body: { upload: "u1", size: 10, replace: false } });
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
    expect(c.getByText("1 file uploaded and checked")).toBeVisible();
    await userEvent.click(c.getByRole("button", { name: "Clear finished" }));
    expect(c.queryByText("Uploaded")).toBeNull();
  });

  it("asks about a name that is there, and starts again with the answer", async () => {
    const calls = world({ [`POST ${F}/upload/start`]: (_: string, b: { if_exists?: string }) => (b.if_exists ? started(3, { replace: true })
      : { body: { status: "exists", message: "a.txt is already here.", choices: [{ key: "replace", label: "Replace", what: "The old one goes." },
        { key: "keep-both", label: "Keep both", what: "Saved as a (2).txt." }, { key: "skip", label: "Skip", what: "Nothing is sent." }] } }) });
    const c = await card();
    pick(new File(["abc"], "a.txt"));
    expect(await c.findByText("a.txt is already here.")).toBeVisible();
    expect(c.getByText("The old one goes.")).toBeVisible();
    expect(sent(calls, "/part")).toHaveLength(0);
    await userEvent.click(c.getByRole("button", { name: "Replace" }));
    expect(await c.findByText("Uploaded")).toBeVisible();
    expect(sent(calls, "/start")[1]).toMatchObject({ body: { if_exists: "replace" } });
    expect(sent(calls, "/finish")[0]).toMatchObject({ body: { replace: true } });
  });

  it("says the name a kept copy was saved under", async () => {
    world({ [`POST ${F}/upload/start`]: () => started(3, { key: "a (2).txt" }), [`POST ${F}/upload/finish`]: { status: "done", key: "a (2).txt" } });
    const c = await card();
    pick(new File(["abc"], "a.txt"));
    expect(await c.findByText("Uploaded as a (2).txt")).toBeVisible();
  });

  it("asks again when the name appeared meanwhile: Skip clears the pieces", async () => {
    const calls = world({ [`POST ${F}/upload/start`]: () => started(3), [`POST ${F}/upload/finish`]: { status: "exists", message: "a.txt is already here.",
      choices: [{ key: "replace", label: "Replace" }, { key: "skip", label: "Skip" }] } });
    const c = await card();
    pick(new File(["abc"], "a.txt"));
    await userEvent.click(await c.findByRole("button", { name: "Skip" }));
    expect(await c.findByText("Skipped: nothing was sent")).toBeVisible();
    await waitFor(() => expect(sent(calls, "/stop")[0]).toMatchObject({ body: { upload: "u1" } }));
  });

  it("Stop ends the upload and clears its pieces; it goes on while the card is closed", async () => {
    const calls = world({ [`POST ${F}/upload/start`]: () => started(8) });
    const plain = fetch;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => (init?.method === "PUT"
      ? new Promise((_, no) => init.signal!.addEventListener("abort", () => no(new DOMException("Aborted", "AbortError")))) : plain(url, init))));
    const c = await card();
    pick(new File(["01234567"], "a.txt"));
    await c.findByRole("progressbar");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByTestId("files")).toBeNull());
    await userEvent.click(screen.getByRole("button", { name: /Canal logs/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Stop a.txt" }));
    expect(await screen.findByText("Stopped: nothing was saved")).toBeVisible();
    expect(sent(calls, "/stop")).toHaveLength(1);
    expect(sent(calls, "/finish")).toHaveLength(0);
  });

  it("sends a piece that did not get through again, and says a refusal", async () => {
    let n = 0;
    const calls = world({ [`POST ${F}/upload/start`]: () => started(3),
      [`PUT ${F}/upload/part`]: () => (++n === 1 ? { status: 502, body: { error: "Canal: it did not answer" } } : n === 2 ? { body: { status: "sent" } } : { status: 403, body: { error: "Canal: you may not add files here." } }) });
    const c = await card();
    pick(new File(["abc"], "a.txt"));
    expect(await c.findByText("Uploaded")).toBeVisible();
    pick(new File(["abc"], "b.txt"));
    expect(await c.findByText(/Not uploaded. Canal: you may not add files here./)).toBeVisible();
    expect(sent(calls, "/part")).toHaveLength(3);
    expect(sent(calls, "/stop")).toHaveLength(1);
  });

  it("refuses a file that is too large, and leaves a dropped folder out", async () => {
    const calls = world();
    const c = await card();
    pick(new File(["x".repeat(101)], "big.bin"));
    expect(await c.findByText(/This file is 101 bytes. An upload here can be at most 100 bytes./)).toBeVisible();
    const folder = { webkitGetAsEntry: () => ({ isDirectory: true }) };
    fireEvent.drop(screen.getByTestId("files"), { dataTransfer: { types: ["Files"], files: [new File([], "dir")], items: [folder] } });
    expect(c.getByText(/Folders were left out/)).toBeVisible();
    expect(sent(calls, "/start")).toHaveLength(0);
  });

  it("opens the download link once, only a https one, and says a sample's words", async () => {
    const opened: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { opened.push(`${this.href} ${this.target} ${this.rel}`); });
    let answer: unknown = { status: "ready", url: "https://files.example/level.csv?signed" };
    world({ [`POST ${F}/download`]: () => ({ body: answer }) });
    const c = await card();
    const press = () => userEvent.click(c.getByRole("button", { name: "Download level.csv" }));
    await press();
    await waitFor(() => expect(opened).toEqual(["https://files.example/level.csv?signed _blank noopener noreferrer"]));
    answer = { status: "ready", url: "javascript:alert(1)" };
    await press();
    expect(await c.findByText(/download link the console cannot open/)).toBeVisible();
    answer = { status: "example", message: "Example data: there is no real file." };
    await press();
    expect(await c.findByText("Example data: there is no real file.")).toBeVisible();
    expect(opened).toHaveLength(1);
  });
});

describe("a person's own AWS sign-in", () => {
  const A = "/api/v1/plugins/canal/aws-sign-in";
  const ASK = { ...PAGE, example: undefined, rows: [], upload: { ...UPLOAD, on: false, line: "Sign in to AWS first." },
    sign_in: { state: "needed", title: "Sign in to AWS to see your files", label: "Sign in to AWS", line: "You use your own AWS sign-in." } };
  const IN = { ...PAGE, example: undefined, sign_in: { state: "signed-in", line: "Signed in to AWS as sam" } };
  const PAGE_AT = "/api/v1/plugins/canal/pages/logs/files";
  const signInCard = async () => {
    openAt("/p/canal/logs");
    await userEvent.click(await screen.findByRole("button", { name: /Canal logs/ }));
    return within(await screen.findByTestId("files-sign-in"));
  };

  it("shows the code to compare, opens AWS, and then the files by themselves", async () => {
    let now: object = { state: "out" }, page: unknown = ASK;
    const calls = world({ [A]: () => ({ body: now }), [`POST ${A}`]: () => { now = { state: "code", code: "KQXT-MBWR", link: "https://device.sso.us-east-1.amazonaws.com/" }; return { body: now }; },
      [PAGE_AT]: () => ({ body: page }) });
    const opened = vi.spyOn(window, "open").mockReturnValue({ opener: null, location: { replace: () => {} }, close: () => {} } as unknown as Window);   // made up: nothing asks AWS
    const c = await signInCard();
    expect(c.getByText("Sign in to AWS to see your files")).toBeVisible();
    expect(c.getByText("You use your own AWS sign-in.")).toBeVisible();
    expect(c.getByRole("button", { name: "Use commands instead" })).toBeVisible();
    expect(c.getByRole("button", { name: "Open as a drive" })).toBeVisible();
    await userEvent.click(c.getByRole("button", { name: "Sign in to AWS" }));
    expect(await c.findByText("KQXT-MBWR")).toBeVisible();
    expect(await c.findByText("The one Tidewater manages")).toBeVisible();
    await userEvent.click(c.getByRole("link", { name: "Open the page Allow access in AWS" }));
    expect(c.getByRole("link", { name: "Open the page Allow access in AWS" })).toHaveAttribute("href", "https://device.sso.us-east-1.amazonaws.com/");
    expect(opened).toHaveBeenCalledWith("about:blank", "_blank", expect.stringContaining("popup"));
    now = { state: "in" };
    page = IN;
    expect(await screen.findByText("Signed in to AWS as sam", {}, { timeout: 6000 })).toBeVisible();
    expect(calls.filter((x) => x.method === "POST")).toHaveLength(1);
  }, 10_000);

  it("Cancel goes back, and an ended sign-in says so with Sign in again", async () => {
    let now: object = { state: "code", code: "KQXT-MBWR", link: "https://device.sso.us-east-1.amazonaws.com/" };
    const calls = world({ [A]: () => ({ body: now }), [`POST ${A}/end`]: () => { now = { state: "out" }; return { body: now }; },
      [PAGE_AT]: { ...ASK, sign_in: { ...ASK.sign_in, problem: "Your AWS sign-in has ended." } } });
    const c = await signInCard();
    await userEvent.click(await c.findByRole("button", { name: "Cancel" }));
    expect(await c.findByText("Your AWS sign-in has ended.")).toBeVisible();
    expect(c.getByRole("button", { name: "Sign in again" })).toBeVisible();
    expect(sent(calls, "/aws-sign-in/end")).toHaveLength(1);
  });

  it("asks which role, none picked beforehand, with AWS's own names in plain words and a company's as it is", async () => {
    let page: unknown = ASK;
    const calls = world({ [A]: { state: "role", roles: ["ReadOnlyAccess", "crm-data-team"] }, [PAGE_AT]: () => ({ body: page }),
      [`POST ${A}/role`]: () => { page = { ...IN, sign_in: { ...IN.sign_in, role: "crm-data-team", change_role: true } }; return { body: { state: "in" } }; } });
    const c = await signInCard();
    const go = await c.findByRole("button", { name: "Continue" });
    expect(go).toBeDisabled();
    expect(c.getAllByRole("radio").filter((r) => (r as HTMLInputElement).checked)).toHaveLength(0);
    expect(c.getByRole("radio", { name: /Look, but not change.*ReadOnlyAccess/ })).toBeInTheDocument();
    expect(c.getByText(/Your company made this role/)).toBeVisible();
    expect(c.queryByText("You use this now")).toBeNull();
    expect(c.getByRole("checkbox", { name: /Use this role next time too/ })).toBeChecked();
    await userEvent.click(c.getByRole("radio", { name: /crm-data-team/ }));
    await userEvent.click(go);
    expect(await screen.findByText("Signed in as crm-data-team. Tidewater uses it next time too.")).toBeVisible();
    expect(await screen.findByRole("button", { name: "Change role" })).toBeVisible();
    expect(sent(calls, "/role").map((x) => x.body)).toEqual([{ role: "crm-data-team", keep: true }]);
  });

  it("a role picked too late: says so, and asks for a new sign-in", async () => {
    let now: object = { state: "role", roles: ["Look", "Work"] };
    world({ [A]: () => ({ body: now }), [PAGE_AT]: ASK,
      [`POST ${A}/role`]: () => { now = { state: "refused", message: "Too late." }; return { status: 409, body: { error: "Too late." } }; } });
    const c = await signInCard();
    await userEvent.click(await c.findByRole("radio", { name: /Work/ }));
    await userEvent.click(c.getByRole("button", { name: "Continue" }));
    expect(await c.findByRole("button", { name: "Sign in again" })).toBeVisible();
    expect(c.queryByRole("radio")).toBeNull();
  });

  it("names the role of last time, and Use another role asks for the list", async () => {
    const calls = world({ [A]: { state: "out", role: "ReadOnlyAccess" }, [`POST ${A}`]: { state: "code", code: "KQXT-MBWR", link: "https://x.example/" }, [PAGE_AT]: ASK });
    const c = await signInCard();
    expect(await c.findByText("ReadOnlyAccess")).toBeVisible();
    await userEvent.click(c.getByRole("button", { name: "Use another role" }));
    expect(await c.findByText("KQXT-MBWR")).toBeVisible();
    expect(sent(calls, "/aws-sign-in").map((x) => x.body)).toEqual([{ another: true }]);
  });

  it("says when the role of last time is gone, also with one left", async () => {
    world({ [A]: { state: "role", roles: ["PowerUserAccess"], gone: "ReadOnlyAccess" }, [PAGE_AT]: ASK });
    const c = await signInCard();
    expect(await c.findByRole("status")).toHaveTextContent("AWS no longer gives you ReadOnlyAccess, the role you used last time. You have one role left.");
    expect(c.getByRole("button", { name: "Continue" })).toBeDisabled();
  });

  it("somebody else's sign-in, and one nobody knows whose, have a page with Try again", async () => {
    let now: object = { state: "refused", why: "someone-else", message: "x" };
    const calls = world({ [A]: () => ({ body: now }), [`POST ${A}`]: () => { now = { state: "refused", why: "not-known", message: "y" }; return { body: now }; }, [PAGE_AT]: ASK });
    const c = await signInCard();
    expect(await c.findByText("Someone else pressed Allow")).toBeVisible();
    expect(c.getByText(new RegExp(`You're signed in to Tidewater as ${ADMIN_ME.person!.name}, but AWS says another person allowed this`))).toBeVisible();
    await userEvent.click(c.getByRole("button", { name: "Try again" }));
    expect(await c.findByText("AWS didn't say whose sign-in this is")).toBeVisible();
    expect(c.getByText("Tidewater didn't use it. Try again in a minute.")).toBeVisible();
    expect(sent(calls, "/aws-sign-in")).toHaveLength(1);
  });

  it("Change role asks first, stops uploads, marks the role in use, and Cancel keeps the sign-in there was", async () => {
    const READS = { ...IN, upload: { ...UPLOAD, on: false, line: "Ask the owner.", reason: "aws-access" }, sign_in: { ...IN.sign_in, role: "ReadOnlyAccess", change_role: true } };
    let now: object = { state: "in" };
    const calls = world({ [A]: () => ({ body: now }), [PAGE_AT]: READS,
      [`POST ${A}`]: () => { now = { state: "role", roles: ["ReadOnlyAccess", "PowerUserAccess"], in_use: "ReadOnlyAccess", changing: true }; return { body: { ...now } }; },
      [`POST ${A}/keep`]: () => { now = { state: "in" }; return { body: now }; } });
    const c = await card();
    expect(c.getByText("Ask the owner.")).toBeVisible();
    await userEvent.click(c.getByRole("button", { name: "Change role" }));
    const ask = within(await screen.findByTestId("files-sign-in"));
    await userEvent.click(ask.getByRole("button", { name: "Keep this role" }));
    expect(await screen.findByTestId("files")).toBeVisible();
    expect(calls.filter((x) => x.method === "POST")).toHaveLength(0);
    await userEvent.click(await screen.findByRole("button", { name: "Change role" }));
    await userEvent.click(await screen.findByRole("button", { name: "Go to AWS" }));
    expect(await screen.findByText("You use this now")).toBeVisible();
    expect(sent(calls, "/aws-sign-in").map((x) => x.body)).toEqual([{ change: true }]);
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await screen.findByTestId("files")).toBeVisible();
    expect(sent(calls, "/keep")).toHaveLength(1);
    expect(sent(calls, "/end")).toHaveLength(0);
  });

  it.each([
    ["AWS access, and another role to change to", "aws-access", true, true],
    ["AWS access, and no other role", "aws-access", false, false],
    ["the bucket", "bucket", true, false],
    ["not known", "unknown", true, false],
    ["a word from a later S3", "something-new", true, false],
    ["no word, from an older S3", undefined, true, false],
  ])("Upload off because of %s: S3's own line, and Change role named only where it may help", async (_, reason, change_role, offered) => {
    world({ [A]: { state: "in" }, [PAGE_AT]: { ...IN, upload: { ...UPLOAD, on: false, line: "Ask the owner.", ...(reason && { reason }) },
      sign_in: { ...IN.sign_in, role: "ReadOnlyAccess", change_role } } });
    const c = await card();
    expect(c.getByText("Ask the owner.")).toBeVisible();
    expect(c.getByRole("button", { name: "Upload" })).toBeDisabled();
    expect(c.queryByText(/This role can read, not add/)).toBeNull();
    const line = c.queryByText((_t, e) => e?.tagName === "P" && e.textContent === "If you have a role that can, press Change role.");
    expect(!!line).toBe(offered);
  });

  it("without an address, people get a message to send and an admin the way to Settings", async () => {
    const NONE = { ...ASK, sign_in: { ...ASK.sign_in, no_address: true } };
    const calls = world({ [PAGE_AT]: NONE });
    const c = await signInCard();
    expect(c.getByText("Files aren't set up here yet")).toBeVisible();
    expect(c.getByRole("button", { name: "Copy a message to send" })).toBeVisible();
    expect(c.getByRole("button", { name: "Use commands instead" })).toBeVisible();
    expect(calls.some((x) => x.url.includes("aws-sign-in"))).toBe(false);
    cleanup();
    world({ [PAGE_AT]: NONE, "/api/v1/me": { ...ADMIN_ME, aws_address: true } });
    const a = await signInCard();
    expect(a.getByRole("link", { name: "Add the address in Settings" })).toHaveAttribute("href", "/app/settings/aws");
    expect(a.getByRole("button", { name: "Use commands instead" })).toBeVisible();
  });

  it("Sign out of AWS stops an upload, clears its pieces, then ends the sign-in", async () => {
    let page: unknown = IN;
    const calls = world({ [A]: { state: "out" }, [PAGE_AT]: () => ({ body: page }), [`POST ${F}/upload/start`]: () => started(12),
      [`PUT ${F}/upload/part`]: () => ({ status: 503, body: { error: "Busy" } }),
      [`POST ${A}/end`]: () => { page = ASK; return { body: { state: "out" } }; } });
    AGAIN_MS.splice(0, 3, 60_000, 60_000, 60_000);
    const c = await card();
    pick(new File(["0123456789ab"], "a.txt"));
    await waitFor(() => expect(sent(calls, "/part").length).toBeGreaterThan(0));
    await userEvent.click(c.getByRole("button", { name: "Sign out of AWS" }));
    expect(await screen.findByTestId("files-sign-in")).toBeVisible();
    const order = calls.filter((x) => x.method === "POST").map((x) => x.url.split("/").pop());
    expect(order).toEqual(["start", "stop", "end"]);
  });
});

it("goes to another folder from its first page, other words of the address kept", () => {
  expect(folderAt("/v1/pages/b/files?prefix=a/b/&region=eu-west-1&after=x&q=y", "a b/")).toBe("/v1/pages/b/files?prefix=a+b%2F&region=eu-west-1");
  expect(folderAt("/v1/pages/b/files", "")).toBe("/v1/pages/b/files?prefix=");
});

it("writes sizes a person can read", () => {
  expect([1, 900, 1536, 25 * 1024 * 1024].map(sizeWords)).toEqual(["1 byte", "900 bytes", "1.5 KB", "25 MB"]);
});
