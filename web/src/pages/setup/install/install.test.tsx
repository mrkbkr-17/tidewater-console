import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChooseTools, hasInstallPage, InstallTools } from ".";
import { readInstall } from "./state";
import { StandIn } from "./stand-in";
import { I } from "./words";

// The install pages with a stand-in for the server: every state, a console that restarts, and what a screen reader hears.

const onNext = vi.fn(), onSkip = vi.fn(), onDone = vi.fn();
beforeEach(() => { vi.useFakeTimers(); vi.clearAllMocks(); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const pass = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function show(server: StandIn, page: React.ReactNode) {
  vi.stubGlobal("fetch", vi.fn(server.answer));
  const shown = render(<StrictMode><QueryClientProvider client={new QueryClient()}><MemoryRouter>{page}</MemoryRouter></QueryClientProvider></StrictMode>);
  await pass(50);
  return shown;
}
const install = (server: StandIn, ids = ["s3", "ec2"]) => show(server, <InstallTools ids={ids} onDone={onDone} />);
const title = () => screen.getByRole("heading", { level: 1 }).textContent;
const rows = () => screen.getAllByRole("listitem").map((li) => li.textContent);
const press = async (name: string) => { fireEvent.click(screen.getByRole("button", { name })); await pass(50); };
const heard = () => screen.getAllByRole("status").map((s) => s.textContent).join("");

describe("which tools do you want", () => {
  const level = (value: string, title: string, suggested = false) => ({ value, title, text: title + " it.", allows: "", suggested });
  const FACTS = [{ id: "s3", name: "Amazon S3", levels: [level("manage", "Manage")], can: [{ title: "Make buckets.", text: "" }], cant: [{ title: "Open your files", text: "" }] },
    { id: "ec2", name: "Amazon EC2", levels: [level("look", "View"), level("basic", "Operate", true), level("full", "Manage")], can: [], cant: [] }];
  const choose = (server: StandIn, picked?: string[]) => show(server, <ChooseTools facts={FACTS} onNext={onNext} onSkip={onSkip} picked={picked} />);

  it("ticks nothing at first, hands on what was ticked with the level its maker suggests, and installs nothing", async () => {
    const server = new StandIn();
    await choose(server);
    expect(title()).toBe("What do you want to set up?");
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes).toHaveLength(4);   // and "Just the Tidewater console"
    for (const b of boxes) expect(b).not.toBeChecked();
    expect(screen.getByRole("button", { name: I.choose.next })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "Amazon EC2" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Amazon S3" }));
    await press(I.choose.next);
    expect(onNext).toHaveBeenCalledWith(["s3", "ec2"], { s3: { level: "manage" }, ec2: { level: "basic" } });
    expect(server.starts).toEqual([]);
  });

  it("one tool only, one that is installed already, what was ticked before, and just the console", async () => {
    await choose(new StandIn({ s3: { state: "installed" } }, {}, 1), ["s3", "gone"]);
    const box = screen.getByRole("checkbox", { name: "Amazon S3" });
    expect(box).toBeChecked();
    expect(box).toHaveAccessibleDescription("Make private, encrypted buckets. See what they cost and who can open them.");
    await press(I.choose.next);
    expect(onNext).toHaveBeenCalledWith(["s3"], { s3: { level: "manage" } });
    fireEvent.click(screen.getByRole("checkbox", { name: I.choose.none[0] }));
    expect(box).not.toBeChecked();
    await press(I.choose.next);
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it("waits for a console that is restarting", async () => {
    const server = new StandIn();
    server.down = true;
    await choose(server);
    await pass(20_000);
    expect(screen.queryByRole("alert")).toBeNull();
    server.down = false;
    await pass(4_000);
    expect(title()).toBe(I.choose.title);
  });
});

describe("installing", () => {
  it("starts once by itself, goes through every state and does not move on by itself", async () => {
    const server = new StandIn();
    await install(server);
    expect(server.starts).toEqual([["s3", "ec2"]]);
    expect(title()).toBe("Installing your tools");
    expect(document.body).toHaveTextContent("You can close this page. The installation carries on.");
    expect(rows()).toEqual(["Tidewater for Amazon S3Installing", "Tidewater for Amazon EC2Waiting"]);
    expect(screen.queryByRole("button")).toBeNull();
    server.set({ s3: { state: "installed" }, ec2: { state: "installing" } });
    await pass(2_100);
    expect(rows()).toEqual(["Tidewater for Amazon S3Installed", "Tidewater for Amazon EC2Installing"]);
    expect(heard()).toContain("Tidewater for Amazon S3: Installed. Tidewater for Amazon EC2: Installing.");
    server.set({ ec2: { state: "installed" } }, false);
    await pass(2_100);
    expect(title()).toBe("Your tools are installed");
    expect(document.body).toHaveTextContent("Nothing has happened in AWS yet.");
    expect(heard()).toContain("Your tools are installed.");
    await pass(30_000);
    expect(onDone).not.toHaveBeenCalled();
    await press("Continue");
    expect(onDone).toHaveBeenCalledWith(["s3", "ec2"]);
    expect(server.starts).toHaveLength(1);
  });

  it("one tool: its own name in the titles", async () => {
    const server = new StandIn();
    await install(server, ["s3"]);
    expect(title()).toBe("Installing Tidewater for Amazon S3");
    server.set({ s3: { state: "installed" } }, false);
    await pass(2_100);
    expect(title()).toBe("Tidewater for Amazon S3 is installed");
  });

  it("leaves out what is installed already", async () => {
    const server = new StandIn({ s3: { state: "installed" } });
    await install(server);
    expect(server.starts).toEqual([["ec2"]]);
    cleanup();
    const both = new StandIn({ s3: { state: "installed" }, ec2: { state: "installed" } });
    await install(both);
    expect(both.starts).toEqual([]);
    expect(title()).toBe("Your tools are installed");
  });

  it("closed and opened again in the middle: the true state, and no second start", async () => {
    const server = new StandIn({ s3: { state: "installed" }, ec2: { state: "installing" } }, { running: true });
    await install(server);
    expect(rows()).toEqual(["Tidewater for Amazon S3Installed", "Tidewater for Amazon EC2Installing"]);
    expect(server.starts).toEqual([]);
  });

  it("the console restarts for a minute: no error, nothing false, then the true state", async () => {
    const server = new StandIn();
    await install(server);
    server.down = true;
    for (let n = 0; n < 12; n++) {
      await pass(5_000);
      expect(screen.queryByRole("alert")).toBeNull();
      expect(rows()).toEqual(["Tidewater for Amazon S3Installing", "Tidewater for Amazon EC2Waiting"]);
    }
    server.set({ s3: { state: "installed" }, ec2: { state: "installed" } }, false);
    server.down = false;
    await pass(4_000);
    expect(title()).toBe("Your tools are installed");
    expect(server.starts).toHaveLength(1);
  });

  it("opened while the console restarts: it waits, then starts; after a long time it says so and goes on asking", async () => {
    const server = new StandIn();
    server.down = true;
    await install(server);
    await pass(60_000);
    expect(screen.queryByRole("alert")).toBeNull();
    await pass(45_000);
    expect(screen.getByRole("alert")).toHaveTextContent("Could not reach the console.");
    server.down = false;
    await pass(4_000);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(server.starts).toEqual([["s3", "ec2"]]);
  });

  it("a start that got no answer is sent again once the console answers", async () => {
    const server = new StandIn();
    server.refuse = { status: 503, body: {} };
    await install(server);
    expect(rows()).toEqual(["Tidewater for Amazon S3Waiting", "Tidewater for Amazon EC2Waiting"]);
    server.refuse = null;
    await pass(4_500);
    expect(server.starts).toHaveLength(2);
    expect(rows()).toEqual(["Tidewater for Amazon S3Installing", "Tidewater for Amazon EC2Waiting"]);
  });

  it("another installation is running: it waits for it, then starts its own", async () => {
    const server = new StandIn({ redshift: { state: "installing" } }, { running: true });
    await install(server, ["s3"]);
    expect(server.starts).toEqual([]);
    expect(rows()).toEqual(["Tidewater for Amazon S3Waiting"]);
    server.set({ redshift: { state: "installed" } }, false);
    await pass(2_100);
    expect(server.starts).toEqual([["s3"]]);
  });

  it("a start that was taken but never begins is not waited for for ever", async () => {
    const server = new StandIn();
    server.refuse = { status: 202, body: server.now };
    await install(server, ["s3"]);
    expect(rows()).toEqual(["Tidewater for Amazon S3Waiting"]);
    await pass(25_000);
    expect(title()).toBe("Tidewater for Amazon S3 wasn’t installed");
    expect(server.starts).toHaveLength(1);
  });

  it("a refusal is said, and not asked again by itself", async () => {
    const server = new StandIn();
    server.refuse = { status: 403, body: { error: "Only an admin can do this." } };
    await install(server, ["s3"]);
    expect(screen.getByRole("alert")).toHaveTextContent("Only an admin can do this.");
    await pass(10_000);
    expect(server.starts).toHaveLength(1);
    server.refuse = null;
    await press(I.failed.again);
    expect(rows()).toEqual(["Tidewater for Amazon S3Installing"]);
  });

  it("not confirmed yet (409 with nothing running): said once, no loop", async () => {
    const server = new StandIn();
    server.refuse = { status: 409, body: { why: "not_confirmed" } };
    await install(server, ["s3"]);
    await pass(10_000);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(server.starts).toHaveLength(1);
  });
});

describe("not installed", () => {
  const failed = (reason: string, detail = "E: made-up line") => ({ state: "failed" as const, reason, detail });

  it.each([["no_connection", I.failed.no_connection], ["failed_check", I.failed.failed_check], ["busy", I.failed.other], ["disk_full", I.failed.other],
    ["stopped", I.failed.other], ["refused", I.failed.other], ["not_found", I.failed.other], ["other", I.failed.other], ["new-one", I.failed.other]])("%s", async (reason, line) => {
    const server = new StandIn({ s3: failed(reason) });
    await install(server, ["s3"]);
    expect(server.starts).toEqual([]);   // a failure is never tried again by itself
    expect(title()).toBe("Tidewater for Amazon S3 wasn’t installed");
    expect(rows()).toEqual(["Tidewater for Amazon S3Not installed"]);
    expect(document.body).toHaveTextContent(line);
    expect(heard()).toContain(line);
    const fold = screen.getByText("What this computer said").closest("details")!;
    expect(fold.open).toBe(false);
    expect(within(fold).getByText("E: made-up line")).toBeInTheDocument();
  });

  it("one of two: Try again asks for that one only, with the keyboard at the title; Continue without it", async () => {
    const server = new StandIn({ s3: { state: "installed" }, ec2: failed("no_connection", "") });
    await install(server);
    expect(title()).toBe("Tidewater for Amazon EC2 wasn’t installed");
    expect(rows()).toEqual(["Tidewater for Amazon S3Installed", "Tidewater for Amazon EC2Not installed"]);
    expect(screen.queryByText("What this computer said")).toBeNull();
    await press("Try again");
    expect(server.starts).toEqual([["ec2"]]);
    expect(rows()).toEqual(["Tidewater for Amazon S3Installed", "Tidewater for Amazon EC2Installing"]);
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    server.set({ ec2: failed("failed_check") }, false);
    await pass(2_100);
    expect(document.body).toHaveTextContent(I.failed.failed_check);
    await press("Continue without Tidewater for Amazon EC2");
    expect(onDone).toHaveBeenCalledWith(["s3"]);
  });

  it("nothing was installed: Continue without them goes on with no tool", async () => {
    await install(new StandIn({ s3: failed("disk_full"), ec2: failed("no_connection") }));
    expect(title()).toBe("Tidewater for Amazon S3 and Tidewater for Amazon EC2 weren’t installed");
    expect(document.body).toHaveTextContent(I.failed.other);
    expect(document.body).toHaveTextContent(I.failed.no_connection);
    await press("Continue without Tidewater for Amazon S3 and Tidewater for Amazon EC2");
    expect(onDone).toHaveBeenCalledWith([]);
  });

  it("one fails while the next is still installing: the page stays on installing", async () => {
    await install(new StandIn({ s3: failed("other"), ec2: { state: "installing" } }, { running: true }));
    expect(title()).toBe("Installing your tools");
    expect(rows()).toEqual(["Tidewater for Amazon S3Not installed", "Tidewater for Amazon EC2Installing"]);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("can't be done here", () => {
  it("the command for what is missing, Check again, and then the installed page", async () => {
    const server = new StandIn({ s3: { state: "installed" } }, { here: false });
    await install(server, ["s3", "ec2", "redshift"]);
    expect(server.starts).toEqual([]);
    expect(title()).toBe("Install your tools with this command");
    expect(screen.getByText("sudo apt install -y tidewater-ec2 tidewater-redshift")).toBeInTheDocument();
    expect(screen.queryByRole("listitem")).toBeNull();
    server.set({ ec2: { state: "installed" } });
    await press("Check again");
    expect(rows()).toEqual(["Tidewater for Amazon S3Installed", "Tidewater for Amazon EC2Installed", "Tidewater for Amazon RedshiftNot installed"]);
    expect(screen.getByText("sudo apt install -y tidewater-redshift")).toBeInTheDocument();
    server.set({ redshift: { state: "installed" } });
    await press("Check again");
    expect(title()).toBe("Your tools are installed");
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    await press("Continue");
    expect(onDone).toHaveBeenCalledWith(["s3", "ec2", "redshift"]);
  });

});

describe("the answer", () => {
  it("rule E: no install page only without the helper and with every offered tool installed", () => {
    const all = { s3: { state: "installed" as const } };
    expect(hasInstallPage(new StandIn(all, { here: false }, 1).now)).toBe(false);
    expect(hasInstallPage(new StandIn(all, { here: false }, 2).now)).toBe(true);
    expect(hasInstallPage(new StandIn(all, {}, 1).now)).toBe(true);
    expect(hasInstallPage(readInstall(null))).toBe(false);
  });

  it("an odd package name never gets into the command", () => {
    const tool = (p: string) => ({ id: "s3", name: "Amazon S3", package: p, state: "available" });
    expect(readInstall({ here: false, tools: [tool("tidewater-s3; reboot"), tool("-o x"), null] }).tools).toEqual([]);
    expect(readInstall({ here: false, tools: [tool("tidewater-s3")] }).tools).toHaveLength(1);
  });
});
