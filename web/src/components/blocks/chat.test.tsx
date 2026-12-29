import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { keptDraft } from "@/lib/drafts";

// The chat page kind (contract section 4, "Chat"), as a made-up queue tool sends it.
const TOOL = {
  id: "queue", name: "Queue (made up)", version: "1.0.0", answering: true,
  tabs: [{ key: "chat", label: "Chat", kind: "chat", source: "/v1/pages/chat" }],
  request_types: [], agents: [], now_checks: [],
};
const CARD = { id: "ask-guide", kind: "question", job: "guide", project: "garden", title: "Guide",
  text: "Which format should the guide use?", choices: ["Short guide", "Reference manual", "Both"], pick: 1, words: true, more: 2 };
const PAGE = {
  contract: "v1", kind: "chat", title: "Chat", send: "/v1/pages/chat/send",
  lines: [
    { at: "2026-12-15T09:00:00Z", who: "owner", text: "What needs me?" },
    { at: "2026-12-15T09:00:05Z", who: "coordinator", text: "One question waits: the guide's format.",
      updates: ["Done: paint-fence"], status: "1 running · 1 waiting on you" },
  ],
  cards: [CARD], updates: ["Waiting on you: guide"], status: "1 running · 1 waiting on you",
};
const SENT = "/api/v1/plugins/queue/chat/chat";

afterEach(() => vi.unstubAllGlobals());

function api(send: unknown = { v: 1, reply: "Noted.", status: "ok", updates: [], cards: [] }) {
  return mockApi({
    "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: null },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] },
    "/api/v1/plugins/agents": { rows: [] },
    "/api/v1/plugins/queue/pages/chat": PAGE,
    ["POST " + SENT]: send,
  });
}

describe("chat page", () => {
  it("draws the lines in order: updates, then the words, then one status line; and the pending updates", async () => {
    api();
    openAt("/p/queue/chat");
    const talk = await screen.findByRole("list", { name: "Conversation" });
    const items = within(talk).getAllByRole("listitem").filter((li) => li.dataset.who);
    expect(items.map((li) => li.dataset.who)).toEqual(["owner", "coordinator"]);
    const reply = items[1];
    const text = reply.textContent || "";
    expect(text.indexOf("Done: paint-fence")).toBeLessThan(text.indexOf("One question waits"));
    expect(text.indexOf("One question waits")).toBeLessThan(text.indexOf("1 running · 1 waiting on you"));
    expect(within(reply).getAllByTestId("line-status")).toHaveLength(1);
    expect(screen.getByTestId("chat-status")).toHaveTextContent("1 running · 1 waiting on you");
    expect(screen.getByRole("region", { name: "New since you last wrote" })).toHaveTextContent("Waiting on you: guide");
  });

  it("shows each choice as a button with the pick marked, and a tap sends the card and its one-based choice", async () => {
    const calls = api();
    openAt("/p/queue/chat");
    const card = await screen.findByRole("listitem", { name: "Guide" });
    expect(within(card).getByRole("button", { name: "1. Short guide (suggested)" })).toBeInTheDocument();
    expect(within(card).getByText("2 more choices in Needs you.")).toBeInTheDocument();
    // The pick is only marked: nothing was sent before the tap.
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
    await userEvent.click(within(card).getByRole("button", { name: "2. Reference manual" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "POST")).toHaveLength(1));
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).toBe(SENT);
    expect(post.body).toEqual({ card: "ask-guide", choice: 2 });
    // The page is read again after a send.
    await waitFor(() => expect(calls.filter((c) => c.url === "/api/v1/plugins/queue/pages/chat").length).toBeGreaterThan(1));
  });

  it("answers a card in the person's own words", async () => {
    const calls = api();
    openAt("/p/queue/chat");
    const box = await screen.findByRole("textbox", { name: "Your own words for: Which format should the guide use?" });
    await userEvent.type(box, "A one-page sheet");
    await userEvent.click(screen.getByRole("button", { name: "Answer" }));
    await waitFor(() => expect(calls.find((c) => c.method === "POST")?.body).toEqual({ card: "ask-guide", text: "A one-page sheet" }));
  });

  it("sends a message once, clears the box on success", async () => {
    const calls = api();
    openAt("/p/queue/chat");
    const box = await screen.findByRole("textbox", { name: "Message to Queue (made up)" });
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    await userEvent.type(box, "What needs me?");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(box).toHaveValue(""));
    const posts = calls.filter((c) => c.method === "POST");
    expect(posts).toHaveLength(1);
    expect(posts[0].body).toEqual({ message: "What needs me?" });
  });

  it("keeps what is typed while a send is on its way", async () => {
    let answer = () => {};
    const held = new Promise<void>((go) => { answer = go; });
    api();
    const at_once = fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => { if (init?.method === "POST") await held; return at_once(url, init); });
    openAt("/p/queue/chat");
    const box = await screen.findByRole("textbox", { name: "Message to Queue (made up)" });
    await userEvent.type(box, "What needs me?");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await userEvent.type(box, " And the garden?");
    answer();
    await waitFor(() => expect(box).toHaveValue("And the garden?"));
  });

  it("a send that fails keeps what was typed after it too", async () => {
    let answer = () => {};
    const held = new Promise<void>((go) => { answer = go; });
    api(() => ({ status: 409, body: { error: "Queue (made up): The coordinator is answering another message." } }));
    const at_once = fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => { if (init?.method === "POST") await held; return at_once(url, init); });
    openAt("/p/queue/chat");
    const box = await screen.findByRole("textbox", { name: "Message to Queue (made up)" });
    await userEvent.type(box, "What needs me?");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await userEvent.type(box, " And the garden?");
    answer();
    expect(await screen.findByRole("alert")).toHaveTextContent("answering another message");
    expect(keptDraft("chat queue chat")).toBe("What needs me? And the garden?");   // what is there when they leave and come back
  });

  it("keeps the words and says why when a send fails, and never sends it again by itself", async () => {
    const calls = api(() => ({ status: 409, body: { error: "Queue (made up): The coordinator is answering another message." } }));
    openAt("/p/queue/chat");
    const box = await screen.findByRole("textbox", { name: "Message to Queue (made up)" });
    await userEvent.type(box, "Hold the garden jobs");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("answering another message");
    expect(box).toHaveValue("Hold the garden jobs");
    await new Promise((r) => setTimeout(r, 50));
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });
});
