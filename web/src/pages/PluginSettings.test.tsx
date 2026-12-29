import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { shown } from "./PluginSettings";

afterEach(() => vi.unstubAllGlobals());

const PLUGINS = { plugins: [{ id: "lamps", name: "Lamps (sample)", version: "1.0.0", answering: true, section: { label: "Lamps" },
  tabs: [{ key: "lamps", label: "Lamps", kind: "list", source: "/v1/pages/lamps" }], request_types: [], settings: true }] };
const EMPTY = { "/api/v1/plugins": PLUGINS, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] } };
const SECTIONS = [
  { key: "house", label: "House", line: "Rooms and how bright the lamps are.", fields: [
    { key: "rooms", label: "Rooms", kind: "list", default: ["hall"], help: "One room per line." },
    { key: "brightness", label: "Brightness", kind: "number", default: 80, min: 0, max: 100, unit: "%" },
    { key: "night_mode", label: "Night mode", kind: "toggle", default: false, help: "Dims every lamp after 22:00." }] },
  { key: "backups", label: "Backups", fields: [
    { key: "backup_region", label: "Backup region", kind: "choice", default: "eu-west-2", needs_aws: true,
      choices: [{ value: "eu-west-2", label: "London" }, { value: "us-east-1", label: "N. Virginia" }] }] },
];
const DOC = { plugin: { id: "lamps", name: "Lamps (sample)", label: "Lamps" }, line: "How the sample house is set up.",
  sections: SECTIONS, values: { rooms: ["hall", "study"], brightness: 80, night_mode: false, backup_region: "eu-west-2" },
  base: "rev-1", waiting: {}, status: [{ label: "Made-up account", tone: "ok", line: "The sample house answers." }],
  problem: null, answering: true };
const API = "/api/v1/plugins/lamps/settings";

describe("Settings > a tool", () => {
  it("shows each section with its values, status lines and marks, and sits under Settings in the menu", async () => {
    mockApi({ ...EMPTY, [API]: DOC });
    openAt("/settings/tools/lamps");
    expect(await screen.findByRole("heading", { name: "Lamps settings" })).toBeInTheDocument();
    const house = screen.getByRole("table", { name: "House" });
    expect(within(house).getByText("hall, study")).toBeInTheDocument();
    expect(within(house).getByText("80%")).toBeInTheDocument();
    expect(within(house).getByText("Off")).toBeInTheDocument();
    expect(within(house).getAllByText("Default")).toHaveLength(2);
    const backups = screen.getByRole("table", { name: "Backups" });
    expect(within(backups).getByText("London")).toBeInTheDocument();
    expect(within(backups).getByText("Asks you first")).toBeInTheDocument();
    expect(screen.getByText("The sample house answers.")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Lamps/ }).some((a) => a.getAttribute("href") === "/app/settings/tools/lamps")).toBe(true);
  });

  it("edits a section in a pop-up card and saves that section with what was read", async () => {
    const calls = mockApi({ ...EMPTY, [API]: DOC,
      [`PUT ${API}`]: (_u: string, body: { values: Record<string, unknown> }) => ({ body: { ...DOC, values: { ...DOC.values, ...body.values }, base: "rev-2", message: "Saved.", saved: true } }) });
    openAt("/settings/tools/lamps");
    await userEvent.click(await screen.findByRole("button", { name: "Edit House" }));
    const card = await screen.findByTestId("sheet");
    const rooms = within(card).getByLabelText("Rooms");
    await userEvent.type(rooms, "{enter}attic");
    const bright = within(card).getByLabelText("Brightness (%)");
    await userEvent.clear(bright);
    await userEvent.type(bright, "40");
    await userEvent.click(within(card).getByLabelText("Night mode"));
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")!.body).toEqual({ section: "house", base: "rev-1",
      values: { rooms: ["hall", "study", "attic"], brightness: 40, night_mode: true } });
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
    expect(within(screen.getByRole("table", { name: "House" })).getByText("40%")).toBeInTheDocument();
  });

  it("shows the tool's words on the field and keeps the card open; checks numbers before sending", async () => {
    const calls = mockApi({ ...EMPTY, [API]: DOC,
      [`PUT ${API}`]: () => ({ status: 422, body: { error: "Lamps (sample): Night mode keeps lamps dim.", fields: { brightness: "at most 60 with night mode on" } } }) });
    openAt("/settings/tools/lamps");
    await userEvent.click(await screen.findByRole("button", { name: "Edit House" }));
    const card = await screen.findByTestId("sheet");
    const bright = within(card).getByLabelText("Brightness (%)");
    await userEvent.clear(bright);
    await userEvent.type(bright, "500");
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await within(card).findByText(/at most 100/i)).toBeInTheDocument();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    await userEvent.clear(bright);
    await userEvent.type(bright, "90");
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await within(card).findByText(/at most 60 with night mode on/i)).toBeInTheDocument();
    expect(screen.getByTestId("sheet")).toBeInTheDocument();
  });

  it("a setting that changes AWS says it waits for a yes", async () => {
    mockApi({ ...EMPTY, [API]: DOC,
      [`PUT ${API}`]: () => ({ body: { ...DOC, waiting: { backup_region: "Waiting for your yes in Needs you: move backups to N. Virginia." } } }) });
    openAt("/settings/tools/lamps");
    await userEvent.click(await screen.findByRole("button", { name: "Edit Backups" }));
    const card = await screen.findByTestId("sheet");
    expect(within(card).getByText(/The change waits under Needs you\. Once you agree to it there, Tidewater still asks before it changes each bucket\./)).toBeInTheDocument();
    await userEvent.click(within(card).getByText("N. Virginia"));
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Nothing changes in AWS until you say yes/)).toBeInTheDocument();
    expect(await screen.findByText(/Waiting for your yes in Needs you/)).toBeInTheDocument();
  });

  it("when the tool does not answer, shows what can be set but nothing can be changed", async () => {
    mockApi({ ...EMPTY, [API]: { ...DOC, answering: false, status: [], problem: "Lamps (sample): it did not answer. Its settings cannot be read or changed now." } });
    openAt("/settings/tools/lamps");
    expect(await screen.findByRole("alert")).toHaveTextContent(/cannot be read or changed now/);
    expect(screen.getByRole("button", { name: "Edit House" })).toBeDisabled();
  });

  it("words each kind of value plainly", () => {
    expect(shown({ key: "a", label: "A", kind: "list" }, [])).toBe("None");
    expect(shown({ key: "a", label: "A", kind: "text" }, "")).toBe("Not set");
    expect(shown({ key: "a", label: "A", kind: "number", unit: "days" }, 7)).toBe("7 days");
    expect(shown({ key: "a", label: "A", kind: "list", choices: [{ value: "mon", label: "Mon" }] }, ["mon"])).toBe("Mon");
  });
});
