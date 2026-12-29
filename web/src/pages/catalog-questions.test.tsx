import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { CATALOG_TOOL, ID } from "@/test/catalog-answer";
import { questionsAnswer, type QuestionsState } from "@/test/catalog-questions-answer";

// Questions on a table: the tab on its page, the two cards, and the line above the Catalog's list.

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

const API = "/api/v1/plugins/catalog", PLAN = `POST ${API}/plan`, APPLY = `POST ${API}/apply`, LIST = "/p/catalog/catalog-list";
const at = (name: string, view = "&view=questions") => `${LIST}?open=${encodeURIComponent(ID(name))}${view}`;
const BACK = { action: "take-back", number: 5, version: 1 };
function api(state: QuestionsState = "usual", extra: Record<string, Answer> = {}): Call[] {
  return mockApi({
    "/api/v1/plugins": { plugins: [CATALOG_TOOL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [`${API}/pages/`]: (url: string) => { const body = questionsAnswer(url.split("/pages/")[1], state); return body ? { body } : { body: { error: "Catalog: there is no such page" }, status: 404 }; },
    [PLAN]: (_url: string, body: unknown) => ({ body: { status: "ready", line: "It will be saved.", plan: body } }),
    [APPLY]: { status: "done", message: "Question saved.", number: 5, version: 1, undo: true, undo_with: BACK }, ...extra });
}
const plans = (calls: Call[]) => calls.filter((c) => c.method === "POST" && c.url.endsWith("/plan")).map((c) => c.body);
const card = async () => within(await screen.findByRole("dialog"));
const press = async (name: string | RegExp, inside: { findByRole: typeof screen.findByRole } = screen) => userEvent.click(await inside.findByRole("button", { name }));
const rows = async () => within(await screen.findByRole("list", { name: "Questions" })).getAllByRole("listitem");

describe("the tab Questions", () => {
  it("is beside Overview with how many wait, and shows who asked and who answered", async () => {
    api(); openAt(at("sales.orders", ""));
    const tabs = within(await screen.findByRole("navigation", { name: "sales.orders" }));
    expect(tabs.getAllByRole("link").map((l) => l.textContent)).toEqual(["Overview", "Questions 2"]);
    await userEvent.click(tabs.getByRole("link", { name: "Questions 2" }));
    const all = await rows();
    expect(all).toHaveLength(3);
    expect(all[1]).toHaveTextContent("Is a refunded order still in here?Maya R., December 15 · No answer yet");
    expect(all[2]).toHaveTextContent("With tax. The column says so now too.Priya N., the owner, December 10");
    expect(screen.getAllByRole("button", { name: /^Take it back/ })).toHaveLength(1);
    expect(screen.queryByText("How much it is used")).toBeNull();
    expect(screen.queryByRole("searchbox")).toBeNull();
    await userEvent.click(screen.getByRole("link", { name: "Overview" }));
    expect(await screen.findByText("How much it is used")).toBeInTheDocument();
  });

  it("somebody who only looks asks too, and Undo sends what the tool said", async () => {
    const calls = api("reader"); openAt(at("sales.orders"));
    await press("Ask a question");
    const c = await card();
    await press("Ask", c);
    expect(c.getByRole("alert")).toHaveTextContent("Type your question first.");
    await userEvent.type(c.getByLabelText("What do you want to know?"), " Are gifts in here? ");
    await press("Ask", c);
    expect(await screen.findByText("Question saved.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    await press("Undo");
    await waitFor(() => expect(plans(calls)).toEqual([{ action: "ask", id: ID("sales.orders"), text: "Are gifts in here?" }, BACK]));
  });

  it("answers one, and takes one's own back", async () => {
    const calls = api(); openAt(at("sales.orders"));
    await press("Answer: Is a refunded order still in here?");
    const c = await card();
    expect(c.getByText("“Is a refunded order still in here?”")).toBeInTheDocument();
    await userEvent.type(c.getByLabelText("Your answer"), "Yes.");
    await press("Save the answer", c);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await press(/^Take it back/);
    await waitFor(() => expect(plans(calls)).toEqual([{ action: "answer", number: 3, version: 1, text: "Yes." }, { action: "take-back", number: 4, version: 1 }]));
  });

  it("somebody answered first: what is typed stays, theirs shows, and nothing more can be sent", async () => {
    let answered = false;
    api("usual", { [`${API}/pages/questions`]: () => {
      const doc = structuredClone(questionsAnswer(`questions?id=${encodeURIComponent(ID("sales.orders"))}`)!) as { data: { rows: Record<string, unknown>[] } };
      if (answered) Object.assign(doc.data.rows[1], { version: 2, answer: { text: "No, it goes.", by: "Priya N.", at: "2026-12-24T10:00:00+00:00", owner: true } });
      return { body: doc };
    }, [PLAN]: () => { answered = true; return { status: 409, body: { error: "Catalog: Priya N. answered this question while you had it open. Yours is not saved." } }; } });
    openAt(at("sales.orders"));
    await press("Answer: Is a refunded order still in here?");
    const c = await card();
    await userEvent.type(c.getByLabelText("Your answer"), "Yes.");
    await press("Save the answer", c);
    expect(await c.findByText(/Priya N\. answered this question/)).toBeInTheDocument();
    expect(await c.findByText("No, it goes.")).toBeInTheDocument();
    expect(c.getByLabelText("Your answer")).toHaveValue("Yes.");
    expect(c.getByRole("button", { name: "Save the answer" })).toBeDisabled();
  });

  it("a full disk: not saved, what is typed stays, and it never says that it may still go through", async () => {
    const full = "Catalog: Your question could not be saved. The disk of the computer Tidewater runs on is full. What you typed is still here. Tell an admin, then try again.";
    api("usual", { [APPLY]: () => ({ status: 502, body: { error: `${full} The change may still go through: look again before you redo it.` } }) }); openAt(at("sales.orders"));
    await press("Ask a question");
    const c = await card();
    await userEvent.type(c.getByLabelText("What do you want to know?"), "Are gifts in here?");
    await press("Ask", c);
    await waitFor(() => expect(c.getByRole("alert")).toHaveTextContent(full));
    expect(c.getByRole("alert")).not.toHaveTextContent("may still go through");
    expect(c.getByLabelText("What do you want to know?")).toHaveValue("Are gifts in here?");
  });

  it("any other failure keeps the console's warning", async () => {
    api("usual", { [APPLY]: () => ({ status: 502, body: { error: "Catalog did not answer. The change may still go through: look again before you redo it." } }) }); openAt(at("sales.orders"));
    await press(/^Take it back/);
    expect(await screen.findByText(/may still go through/)).toBeInTheDocument();
  });

  it("none yet, a long wait, and one that cannot be read", async () => {
    api("no-questions"); let page = openAt(at("sales.orders"));
    expect(await screen.findByRole("heading", { name: "No questions yet" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Questions" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ask a question" })).toBeInTheDocument();
    page.unmount();
    api("long-wait"); page = openAt(at("sales.orders"));
    expect(await screen.findByTestId("catalog-long-wait")).toHaveTextContent("A question has waited 9 days.The owner, Priya N., may not have seen it.");
    page.unmount();
    api("usual", { [`${API}/pages/questions`]: () => ({ status: 503, body: { error: "Catalog cannot open its file." } }) }); openAt(at("sales.orders"));
    expect(await screen.findByText(/cannot open its file/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("thousands: pages, and a search the tool does", async () => {
    const calls = api("many-questions"); openAt(at("sales.orders"));
    expect(await screen.findByText("Showing 1 to 50 of 3,000.")).toBeInTheDocument();
    await press("Next");
    expect(await screen.findByText("Showing 51 to 100 of 3,000.")).toBeInTheDocument();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search the questions" }), "zzzz");
    expect(await screen.findByRole("heading", { name: "Nothing found" })).toBeInTheDocument();
    expect(calls.filter((c) => c.url.includes("&q=")).map((c) => c.url.split("&").slice(1).join("&"))).toEqual(["q=zzzz"]);
    await press("Clear the search");
    expect(await screen.findByText("Showing 1 to 50 of 3,000.")).toBeInTheDocument();
  });

  it("a Catalog from before questions has no tab, and an old link opens the Overview", async () => {
    api("before"); openAt(at("sales.orders"));
    expect(await screen.findByText("How much it is used")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "sales.orders" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("an admin deletes a question after reading what goes, and Undo sends what the tool said", async () => {
    const line = "The question of Omar T. about sales.web_error will be deleted, with its answer. It can be undone until the end of the day (UTC).", undo_with = { action: "undo", what: "delete-question", number: 2, version: 3 };
    const calls = api("admin", { [PLAN]: (_url: string, body: unknown) => ({ body: { status: "ready", line, plan: body } }), [APPLY]: { status: "done", message: "Question deleted.", number: 2, version: 3, undo: true, undo_with } });
    openAt(at("sales.orders"));
    expect((await screen.findAllByRole("button", { name: /^Delete the question: / }))).toHaveLength(3);
    await press("Delete the question: Is total_usd with or without tax?");
    const c = await card(), applied = () => calls.filter((x) => x.url.endsWith("/apply")).map((x) => x.body);
    expect(await c.findByText(line)).toBeInTheDocument();
    expect(c.getByText("“Is total_usd with or without tax?”")).toBeInTheDocument();
    expect(applied()).toEqual([]);
    await press("Cancel", c);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(applied()).toEqual([]);
    await press("Delete the question: Is total_usd with or without tax?");
    const again = await card();
    await again.findByText(line);
    await press("Delete", again);
    expect(await screen.findByText("Question deleted.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    const plan = { action: "delete-question", number: 2, version: 2 };
    expect(applied()).toEqual([{ plan }]);
    await press("Undo");
    await waitFor(() => expect(plans(calls)).toEqual([plan, plan, undo_with]));
  });

  it("an admin deletes an answer alone, with the version of its row", async () => {
    const calls = api("admin", { [APPLY]: { status: "done", message: "Answer deleted.", number: 2, version: 3 } }); openAt(at("sales.orders"));
    await press("Delete the answer: With tax. The column says so now too.");
    const c = await card();
    await c.findByText("It will be saved.");
    await press("Delete", c);
    expect(await screen.findByText("Answer deleted.")).toBeInTheDocument();
    expect(plans(calls)).toEqual([{ action: "delete-answer", number: 2, version: 2 }]);
  });

  it("a delete the tool says no to, or does not explain, cannot be pressed", async () => {
    const gone = "This question is not there any more. Whoever asked it took it back, or an admin deleted it.";
    for (const [plan, says] of [[{ status: 422, body: { error: "Catalog: not possible", fields: { number: gone } } }, gone], [{ body: { status: "ready", plan: { x: 1 } } }, "The tool did not say what would be deleted, so nothing was deleted."]] as const) {
      const calls = api("admin", { [PLAN]: () => plan }), page = openAt(at("sales.orders"));
      await press("Delete the question: Are test orders in here?");
      const c = await card();
      await waitFor(() => expect(c.getByRole("alert")).toHaveTextContent(says));
      expect(c.getByRole("button", { name: "Delete" })).toBeDisabled();
      expect(calls.some((x) => x.url.endsWith("/apply"))).toBe(false);
      page.unmount();
    }
  });

  it("somebody changed it between the plan and the yes: said, and not sent twice", async () => {
    api("admin", { [APPLY]: () => ({ status: 409, body: { error: "Catalog: Somebody else changed this question while you had it open." } }) }); openAt(at("sales.orders"));
    await press("Delete the question: Are test orders in here?");
    const c = await card();
    await c.findByText("It will be saved.");
    await press("Delete", c);
    expect(await c.findByText(/Somebody else changed this question/)).toBeInTheDocument();
    expect(c.getByRole("button", { name: "Delete" })).toBeDisabled();
  });

  it("no Delete for anybody else, nor with a Catalog that does not say who may", async () => {
    api(); openAt(at("sales.orders"));
    await rows();
    expect(screen.queryByRole("button", { name: /^Delete/ })).toBeNull();
  });

  it("the history says that one was deleted or put back, without its words", async () => {
    const doc = structuredClone(questionsAnswer(`history?id=${encodeURIComponent(ID("sales.orders"))}`)!) as { data: { changes: Record<string, unknown>[] } };
    doc.data.changes = [["answer", { back: true }], ["answer", null], ["question", { back: true }], ["question", null]].map(([what, now]) => ({ ...doc.data.changes[0], what, now }));
    api("admin", { [`${API}/pages/history`]: doc }); openAt(at("sales.orders", ""));
    await press("Who changed what");
    expect((await (await card()).findAllByRole("listitem")).map((r) => r.textContent)).toEqual(["A deleted answer was put back", "An answer was deleted", "A deleted question was put back", "A question was deleted"].map((s) => `${s}Priya N., December 12`));
  });

  it("questions are text, never markup", async () => {
    const nasty = "<img src=x onerror=alert(1)>", doc = structuredClone(questionsAnswer(`questions?id=${encodeURIComponent(ID("sales.orders"))}`)!) as { data: { rows: unknown[] } };
    doc.data.rows = [{ number: 1, text: nasty }, null, { text: "no number" }];
    api("usual", { [`${API}/pages/questions`]: doc }); openAt(at("sales.orders"));
    expect(await rows()).toHaveLength(1);
    expect(document.querySelector("img[src=x]")).toBeNull();
  });
});

describe("questions in the list", () => {
  it("the line says how many wait, shows only those, and leads back", async () => {
    const calls = api(); openAt(`${LIST}?q=sales`);
    expect(await screen.findByTestId("catalog-waiting")).toHaveTextContent("2 questions wait for an answer. Show them");
    // The words searched for are marked, which splits a name.
    expect((await screen.findByRole("link", { name: /orders$/ })).closest("td")).toHaveTextContent("2 questions");
    expect(screen.getByRole("link", { name: /customers$/ }).closest("td")).not.toHaveTextContent("question");
    await press("Show them");
    await waitFor(() => expect(screen.getByTestId("catalog-waiting")).toHaveTextContent("Only things with a question that waits. Show everything"));
    expect(calls.some((c) => c.url.endsWith("/pages/list?show=waiting"))).toBe(true);
    expect(screen.queryByRole("link", { name: /customers$/ })).toBeNull();
    await press("Show everything");
    expect(await screen.findByRole("link", { name: "sales.customers" })).toBeInTheDocument();
  });

  it("nothing waits, or an older Catalog: no line", async () => {
    for (const state of ["no-questions", "before", "older"] as const) {
      api(state); const page = openAt(LIST);
      await screen.findByRole("link", { name: "sales.orders" });
      expect(screen.queryByTestId("catalog-waiting")).toBeNull();
      page.unmount();
    }
  });
});
