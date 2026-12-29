// Test helpers for the pages: the app at an address, and the fetch stand-in (test/mock-api.ts).
import { QueryClient } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "@/App";
import { SETUP_OVER } from "@/pages/first-run/Nudge";

export { ADMIN_ME, mockApi, type Answer, type Call } from "@/test/mock-api";

/** `fresh`: a browser that never saw this console. Else one that knows its first setup is over, as nearly every visit is. `state`: what the
 *  browser kept with the address, as after a reload. */
export function openAt(path: string, fresh = false, state: object = {}) {
  if (!fresh) localStorage.setItem(SETUP_OVER, "1");
  window.history.pushState(state, "", `/app${path}`);
  return render(<App client={new QueryClient({ defaultOptions: { queries: { retry: false } } })} />);
}

/** Presses the button of Home's Needs you row with these words (the `nth` of them), and gives the card it opens. */
export async function openNeed(words: string, nth = 0): Promise<HTMLElement> {
  const row = await waitFor(() => {
    const r = screen.getAllByTestId("need-row").filter((x) => x.textContent!.includes(words))[nth];
    if (!r) throw new Error(`no row says "${words}"`);
    return r;
  });
  await userEvent.click(within(row).getAllByRole("button").at(-1)!);
  return screen.findByTestId("sheet");
}
