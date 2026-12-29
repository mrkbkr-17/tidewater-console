import { useState } from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardFailed, CardProblem, ReadProblem, TryAgain, useFailure } from "./tool-read";
import { ApiError } from "@/lib/api";
import { watchFocus } from "@/lib/focus";

// Every Try again: one press is one request, the keyboard's place is kept, a press that
// fails again says so.

const AGAIN = "Asked again. That did not work either.";
let stop = () => {};
beforeEach(() => { stop = watchFocus(); });
afterEach(() => stop());

/** A read whose answers are given one by one. */
function reads() {
  const out: { ok: (v: string) => void; no: (e: Error) => void }[] = [];
  return { out, ask: vi.fn(() => new Promise<string>((ok, no) => { out.push({ ok, no }); })) };
}
function Read({ ask }: { ask: () => Promise<string> }) {
  const q = useQuery({ queryKey: ["x"], queryFn: ask, retry: false });
  const failure = useFailure("x", q);
  return (
    <main id="content" tabIndex={-1}>
      <section aria-label="Card">
        {failure ? <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} /> : <p>{q.data ?? "Loading"}</p>}
      </section>
    </main>
  );
}
async function failedOnce() {
  const r = reads();
  const client = new QueryClient();
  render(<QueryClientProvider client={client}><Read ask={r.ask} /></QueryClientProvider>);
  await act(async () => r.out[0].no(new Error("The door is stuck.")));
  return { ...r, client, button: await screen.findByRole("button", { name: "Try again" }) };
}

describe("a page's Try again", () => {
  it("sends one request however often it is pressed, and keeps the keyboard", async () => {
    const { out, ask, button } = await failedOnce();
    act(() => { button.focus(); button.click(); button.click(); });
    await waitFor(() => expect(button).toHaveTextContent("Asking again…"));
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveFocus();
    await userEvent.keyboard("{Enter} ");
    expect(ask).toHaveBeenCalledTimes(2);
    await act(async () => out[1].no(new Error("The door is stuck.")));
    expect(await screen.findByText(AGAIN)).toBeInTheDocument();
    expect(button).toHaveFocus();
    expect(button).toHaveTextContent("Try again");
    // The next press starts clean, and once the page is there the keyboard is on the card the button stood on.
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(3));
    expect(screen.queryByText(AGAIN)).toBeNull();
    await act(async () => out[2].ok("Open"));
    expect(await screen.findByText("Open")).toBeInTheDocument();
    const card = screen.getByRole("region", { name: "Card" });
    await waitFor(() => expect(card).toHaveFocus());
    act(() => card.blur());
    expect(card).not.toHaveAttribute("tabindex");
  });

  it("joins a read the page began by itself just before", async () => {
    const { client, ask, button } = await failedOnce();
    act(() => { void client.refetchQueries({ queryKey: ["x"] }); button.click(); });
    await waitFor(() => expect(button).toHaveAttribute("aria-disabled", "true"));
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("does not take the keyboard from someone who went on elsewhere", async () => {
    const { out, button } = await failedOnce();
    act(() => button.click());
    const box = document.body.appendChild(document.createElement("input"));
    box.focus();
    await act(async () => out[1].ok("Open"));
    await screen.findByText("Open");
    expect(box).toHaveFocus();
    box.remove();
  });
});

describe("what else can happen", () => {
  it("a read with old data still shown is not cancelled and sent twice", async () => {
    const again = vi.fn(() => Promise.resolve({ isError: false }));
    render(<CardFailed what="Now" again={again} asking={false}><p>Old</p></CardFailed>);
    await userEvent.click(screen.getByRole("button", { name: "Try again (Now)" }));
    expect(again).toHaveBeenCalledWith({ cancelRefetch: false });
    expect(screen.queryByText(AGAIN)).toBeNull();
  });

  it("something that throws counts as failed again, also on a record that is gone", async () => {
    render(<CardProblem error={new ApiError(404, "Sold.")} again={() => Promise.reject(new Error("no"))} asking={false} back={() => {}} to="the list" />);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(AGAIN)).toBeInTheDocument();
  });

  const Gone = ({ around }: { around: (b: React.ReactNode) => React.ReactNode }) => {
    const [there, setThere] = useState(true);
    return <>{around(there && <TryAgain asking={false} again={() => setThere(false)} />)}</>;
  };
  it("in a pop-up the keyboard goes to where the pop-up starts", async () => {
    render(<Gone around={(b) => <div role="dialog" tabIndex={-1}><input data-initial-focus aria-label="Find" />{b}</div>} />);
    await userEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByRole("textbox")).toHaveFocus());
  });
  it("in the menu it goes to the control beside it, and with none it is left", async () => {
    const { unmount } = render(<Gone around={(b) => <div><select aria-label="Who" />{b}</div>} />);
    await userEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByRole("combobox")).toHaveFocus());
    unmount();
    render(<Gone around={(b) => <div>{b}</div>} />);
    await userEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.queryByRole("button")).toBeNull());
    expect(document.body).toHaveFocus();
  });
});
