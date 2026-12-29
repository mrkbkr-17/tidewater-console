import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { forgetPlaces } from "@/lib/places";

// The work-queue parts of a summary page (contract section 4), as a made-up queue tool sends them.
const QUEUE_TOOL = {
  id: "queue", name: "Queue (made up)", version: "1.0.0", answering: true,
  tabs: [{ key: "queue", label: "Work queue", kind: "summary", source: "/v1/pages/queue" },
    { key: "jobs", label: "Jobs", kind: "list", source: "/v1/pages/jobs" }],
  request_types: [], agents: [], now_checks: [],
};
const BUSY = {
  contract: "v1", kind: "summary", title: "Work queue", line: "2 questions wait for you. Everything else is running.",
  headline: { text: "2 questions wait for you", line: "Everything else is running", tone: "attention" },
  cards: [{ label: "Questions for you", value: 2, tone: "attention" }, { label: "On hold", value: 1 }],
  bar: [{ label: "Alpha busy", value: 2, tone: "ok" }, { label: "Free", value: 3, tone: "idle" }],
  meters: [
    { key: "alpha", label: "Alpha", value: 2, of: 4, ink: "accent", tone: "attention", context: "1 at a prompt" },
    { key: "beta", label: "Beta", value: 0, of: 1, ink: "pink", tone: "idle", context: "Free" },
  ],
  asks: { count: 2, title: "questions for you", line: "1 question · 1 at a prompt", tone: "attention" },
  lists: [
    { key: "running", title: "Running now", style: "bars", empty: "Nothing is running.", rows: [
      { key: "paint-fence", title: "Paint the fence", line: "Alpha · garden · 12 min", ink: "accent",
        flag: { label: "Waiting at a prompt", tone: "attention" }, open: "/v1/pages/jobs/paint-fence", details: "paint-fence" },
      { key: "sweep", title: "Sweep the porch", line: "Alpha · house · 3 min", ink: "accent", flag: { label: "Finishing", tone: "ok" } },
    ] },
    { key: "next", title: "Up next", style: "dots", empty: "Nothing is waiting to start.", rows: [
      { key: "water", title: "Water the plants", side: "garden", ink: "pink" },
    ] },
  ],
};
const QUIET = {
  contract: "v1", kind: "summary", title: "Work queue", line: "Nothing waits for you. Nothing is running.",
  headline: { text: "Nothing waits for you", line: "Nothing is running", tone: "ok" },
  meters: [{ key: "alpha", label: "Alpha", value: 0, of: 4, ink: "accent", tone: "idle", context: "Free" }],
  asks: { count: 0, title: "questions for you", line: "All questions answered", tone: "ok" },
  lists: [{ key: "running", title: "Running now", style: "bars", rows: [], empty: "Nothing is running." },
    { key: "next", title: "Up next", style: "dots", rows: [], empty: "Nothing is waiting to start." }],
};
const JOB = { contract: "v1", kind: "detail", title: "Paint the fence", status: "Waiting at a prompt", tone: "attention",
  facts: [{ label: "Project", value: "garden" }], actions: [{ key: "stop", label: "Stop it", plan: { action: "stop", job: "paint-fence" } }] };
const JOBS = { contract: "v1", kind: "list", title: "Jobs", rows: [
  { key: "water", title: "Water the plants", status: "Ready", tone: "ok", ink: "pink", side: "garden",
    flag: { label: "On hold soon", tone: "attention" }, details: "water" }] };
const NEED = { id: "q1", plugin: "queue", plugin_name: "Queue (made up)", title: "Which colour for the fence?", why: "Paint the fence asks.",
  choices: [{ key: "green", label: "Green", what: "Paints it green.", suggested: true }, { key: "white", label: "White", what: "Paints it white." }] };

afterEach(() => vi.unstubAllGlobals());

function api(page: unknown, needs: unknown[] = [NEED]) {
  return mockApi({
    "/api/v1/plugins": { plugins: [QUEUE_TOOL], registered: [], folder: null },
    "/api/v1/plugins/needs": { items: needs, total: needs.length, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] },
    "/api/v1/plugins/agents": { rows: [] },
    "/api/v1/plugins/queue/pages/queue": page,
    "/api/v1/plugins/queue/pages/jobs/paint-fence": JOB,
    "/api/v1/plugins/queue/pages/jobs": JOBS,
    "POST /api/v1/plugins/queue/plan": { status: "planned", plan: { job: "paint-fence" }, summary: "Stop paint-fence", confirm_name: null },
    "POST /api/v1/plugins/queue/needs/q1/answer": { status: "answered" },
  });
}

describe("work-queue parts", () => {
  it("draws the big headline, a row per agent with its segmented bar, and the two lists", async () => {
    api(BUSY);
    openAt("/p/queue/queue");
    const head = await screen.findByTestId("headline");
    expect(head).toHaveTextContent("2 questions wait for you");
    expect(head).toHaveTextContent("Everything else is running");
    expect(head.querySelector("p")).toHaveClass("text-warn");
    // The line under the title is not repeated when the headline carries it.
    expect(screen.queryByText(/2 questions wait for you\. Everything/)).not.toBeInTheDocument();
    const alpha = screen.getByRole("meter", { name: "Alpha: 2 of 4" });
    expect(alpha.querySelectorAll("i")).toHaveLength(4);
    expect(screen.getByRole("meter", { name: "Beta: 0 of 1" })).toBeInTheDocument();
    expect(screen.getByText("1 at a prompt")).toBeInTheDocument();
    const running = screen.getByRole("region", { name: "Running now" });
    expect(within(running).getByText("Paint the fence")).toBeInTheDocument();
    expect(within(running).getByText("Waiting at a prompt")).toHaveClass("text-warn");
    expect(within(running).getByText("Finishing")).toHaveClass("text-ok");
    const next = screen.getByRole("region", { name: "Up next" });
    expect(within(next).getByText("garden")).toBeInTheDocument();
    expect(next.querySelector("[data-ink='pink'] div")).toHaveClass("border-dotted");
    // The old cards still show; the split bar gives way to the agent rows (same numbers).
    expect(screen.getByText("On hold")).toBeInTheDocument();
    expect(screen.queryByText("Alpha busy")).not.toBeInTheDocument();
  });

  it("Open on the questions card shows the tool's own questions in a pop-up card and answers there", async () => {
    const calls = api(BUSY, [NEED, { ...NEED, id: "other", plugin: "lamps", title: "Not this tool's" }]);
    openAt("/p/queue/queue");
    await userEvent.click(await screen.findByRole("button", { name: /2 questions for you: open/ }));
    const card = await screen.findByTestId("sheet");
    expect(within(card).getAllByText("2 questions for you").length).toBeGreaterThan(0);
    expect(await within(card).findByText("Which colour for the fence?")).toBeInTheDocument();
    expect(within(card).queryByText("Not this tool's")).not.toBeInTheDocument();
    await userEvent.click(within(card).getByRole("button", { name: "Answer" }));
    await waitFor(() => expect(calls).toContainEqual({ url: "/api/v1/plugins/queue/needs/q1/answer", method: "POST", body: { choice: "green" } }));
  });

  it("Back opens the questions card again only while a question waits", async () => {
    const how = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: "back_forward" }] as never);
    const back = async (page: unknown) => {
      sessionStorage.setItem("tidewater.places", JSON.stringify([["default /p/queue/queue", { kept: { asks: true } }]]));
      api(page, []);
      openAt("/p/queue/queue");
      await screen.findByTestId("queue-parts");
    };
    await back(BUSY);
    expect(await screen.findByTestId("sheet")).toBeInTheDocument();
    cleanup();
    await back(QUIET);
    expect(screen.queryByTestId("sheet")).toBeNull();
    how.mockRestore();
    forgetPlaces();
  });

  it("a running job opens its detail in a pop-up card, and its action goes plan first", async () => {
    const calls = api(BUSY);
    openAt("/p/queue/queue");
    await userEvent.click(await screen.findByRole("button", { name: /Paint the fence/ }));
    const card = await screen.findByTestId("sheet");
    expect(await within(card).findByText("Project")).toBeInTheDocument();
    await userEvent.click(within(card).getByRole("button", { name: "Stop it" }));
    expect(await screen.findByLabelText("The plan")).toHaveTextContent("Stop paint-fence");
    expect(calls).toContainEqual({ url: "/api/v1/plugins/queue/plan", method: "POST", body: { action: "stop", job: "paint-fence" } });
  });

  it("a quiet queue: calm headline, no Open, the lists' own empty words", async () => {
    api(QUIET, []);
    openAt("/p/queue/queue");
    const head = await screen.findByTestId("headline");
    expect(head).toHaveTextContent("Nothing waits for you");
    expect(head.querySelector("p")).not.toHaveClass("text-warn");
    expect(screen.queryByRole("button", { name: /: open$/i })).not.toBeInTheDocument();
    expect(screen.getByText("All questions answered")).toBeInTheDocument();
    expect(screen.getByText("Nothing is running.")).toBeInTheDocument();
    expect(screen.getByText("Nothing is waiting to start.")).toBeInTheDocument();
  });

  it('layout "column": one column at every width, questions, agent rows, then the lists', async () => {
    api({ ...BUSY, cards: undefined, bar: undefined, layout: "column" });
    openAt("/p/queue/queue");
    const parts = await screen.findByTestId("queue-parts");
    expect(parts).toHaveAttribute("data-layout", "column");
    expect(parts.className).not.toMatch(/grid-cols/);
    expect(parts.querySelector(".lg\\:col-span-2")).toBeNull();
    const asks = within(parts).getByRole("button", { name: /2 questions for you: open/ });
    const slots = within(parts).getByRole("list", { name: "Slots" });
    const running = within(parts).getByRole("region", { name: "Running now" });
    const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(before(asks, slots) && before(slots, running)).toBe(true);
  });

  it("the questions card never says all is well beside a check that needs a look", async () => {
    const asks = { count: 0, title: "Needs you", line: "Nothing needs you.", tone: "ok" };
    api({ ...BUSY, asks, checks: [{ label: "Copies", tone: "attention", line: "One differs." }] });
    openAt("/p/queue/queue");
    const line = await screen.findByText("No question waits. Health checks: 1 needs a look.");
    expect(line.closest(".bg-warn-soft")).not.toBeNull();
    expect(document.body).not.toHaveTextContent("Nothing needs you.");
  });

  it("without a layout the parts keep their two halves on a wide screen", async () => {
    api(BUSY);
    openAt("/p/queue/queue");
    const parts = await screen.findByTestId("queue-parts");
    expect(parts).toHaveAttribute("data-layout", "halves");
    expect(parts.className).toMatch(/lg:grid-cols/);
  });

  it("Home's tool card reads the hero when the page has no cards", async () => {
    api({ ...BUSY, cards: undefined, bar: undefined, layout: "column",
      hero: { label: "Questions for you", value: 2, tone: "attention", line: "2 questions wait.",
        tiles: [{ label: "Agent slots", value: 2, of: 5 }, { label: "Ready to start", value: 1 }, { label: "On hold", value: 3 }] } });
    openAt("/");
    const card = await screen.findByLabelText("Queue (made up)");
    await within(card).findByText("Questions for you");
    expect(card.querySelector(".hero-num")).toHaveTextContent("2");
    expect(within(card).getByText("Ready to start")).toBeInTheDocument();
    expect(within(card).queryByText("On hold")).toBeNull();               // the first two small figures; the rest is behind Open
    expect(within(card).getByText("2 questions wait.")).toBeInTheDocument();
    expect(within(card).getByText("Needs a look")).toBeInTheDocument();   // the hero's tone, as in Needs you
  });

  it("list rows carry their ink, side word and flag", async () => {
    api(BUSY);
    openAt("/p/queue/jobs");
    expect(await screen.findByText("Water the plants")).toBeInTheDocument();
    expect(screen.getByText("garden")).toBeInTheDocument();
    expect(screen.getByText("On hold soon")).toHaveClass("text-warn");
    expect(document.querySelector("[data-ink='pink']")).toBeInTheDocument();
  });
});
