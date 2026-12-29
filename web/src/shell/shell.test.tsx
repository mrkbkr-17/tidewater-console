import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt } from "@/components/blocks/ops-testkit";
import { buildNav, buildSections, checkPluginTab, SECTIONS } from "./nav";

afterEach(() => vi.unstubAllGlobals());

const CATALOG = { tools: [
  { id: "s3", name: "Tidewater for Amazon S3", what: "Buckets set up right.", state: "available",
    steps: [{ say: "Plug it in:", command: "tw-s3 install --apply" }] },
  { id: "harbour", name: "Tidewater Harbour", what: "Made up. Not included here.", state: "coming", steps: [] },
] };

const EMPTY = { "/api/v1/plugins": { plugins: [] }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] } };

describe("the frame", () => {
  it("the framework itself has only Home, Operate and Settings; tools add their own entries between them", () => {
    expect(SECTIONS.map((s) => s.key)).toEqual(["home", "operate", "settings"]);
    const team = buildSections(buildNav(ADMIN_ME as never));
    expect(team.map((s) => s.key)).toEqual(["home", "operate", "settings"]);
    expect(team[2].tabs.map((t) => t.to)).toEqual(["/settings/tags", "/settings/naming", "/settings/sign-in", "/settings/people", "/settings/updates", "/settings/tell-me", "/settings/budget", "/settings/appearance"]);
    // A tool's settings page goes before Appearance (shared things, tools, then the browser's own choice).
    const tools = buildSections(buildNav(ADMIN_ME as never), [], [{ plugin: "s3", label: "S3", to: "/settings/tools/s3" }]);
    expect(tools[2].tabs.map((t) => t.to)).toEqual(["/settings/tags", "/settings/naming", "/settings/sign-in", "/settings/people", "/settings/updates", "/settings/tell-me", "/settings/budget", "/settings/tools/s3", "/settings/appearance"]);
    expect(checkPluginTab({ plugin: "x", sectionLabel: "X", key: "y", label: "Y", to: "elsewhere" })).toMatch(/console address/);
    const withTool = buildSections(buildNav(ADMIN_ME as never), [{ plugin: "s3", sectionLabel: "S3", key: "b", label: "Buckets", to: "/p/s3/b" }]);
    expect(withTool.map((s) => s.label)).toEqual(["Home", "S3", "Operate", "Settings"]);
  });

  it("shows a label only when one is set", async () => {
    mockApi({ ...EMPTY, "/api/v1/me": { ...ADMIN_ME, environment: null }, "/api/v1/catalog": CATALOG });
    const { unmount } = openAt("/");
    await screen.findByRole("button", { name: /Search or jump to/ });
    await screen.findByText(/No tool is plugged in yet/);
    expect(screen.queryByTitle("From the environment setting")).toBeNull();
    unmount();
    mockApi({ ...EMPTY, "/api/v1/me": { ...ADMIN_ME, environment: { name: "dev", is_prod: false } }, "/api/v1/catalog": CATALOG });
    openAt("/");
    expect(await screen.findByTitle("From the environment setting")).toHaveTextContent("dev");
  });

  it("Home says plainly when no tool is plugged in, and the team sees Now and the way to plug one in", async () => {
    mockApi({ ...EMPTY, "/api/v1/plugins": { plugins: [], registered: [], folder: "/plugins.d" }, "/api/v1/catalog": CATALOG });
    openAt("/");
    expect(await screen.findByText(/No tool is plugged in yet/)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Now" })).toBeInTheDocument();
    expect(await screen.findByText("Tools you can add")).toBeInTheDocument();
    expect(screen.getByText("Ready to add")).toBeInTheDocument();
    expect(screen.getByText("Made up. Not included here.")).toBeInTheDocument();
    expect(screen.queryByText(/paid|add-on/i)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "How to add" }));
    expect(screen.getByText("tw-s3 install --apply")).toBeInTheDocument();
    expect(await screen.findByTestId("needs-pill")).toHaveTextContent("Nothing needs you");
  });
});
