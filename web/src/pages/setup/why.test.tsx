import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mockApi } from "@/components/blocks/ops-testkit";
import { Todo } from "@/pages/first-run/connect-parts";
import { Steps } from "@/pages/sign-in/setup-parts";
import { AwsList } from "./aws/AwsSteps";
import { StepCards, WHY, WhyBox } from "./look";

// The room for "why": a line in a step, and a box on top of a page. The words here are made up.

const BECAUSE = "Made-up reason, in the main AWS account.";
const draw = (what: ReactNode) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{what}</MemoryRouter></QueryClientProvider>);
beforeEach(() => { mockApi({}); });
afterEach(() => vi.unstubAllGlobals());

it.each<[string, (why?: string) => ReactNode]>([
  ["StepCards", (why) => <StepCards steps={[{ title: "Title", why, line: "Do this." }]} />],
  ["Steps", (why) => <Steps rows={[["Title", "Do this.", undefined, undefined, why]]} />],
  ["AwsList", (why) => <AwsList steps={[{ title: "Title", why, line: "Do this." }]} />],
  ["Todo", (why) => <Todo rows={[["Title", "Do this.", why]]} />],
])("%s: the why stands between the title and what to do, with the account's name bold; without one there is nothing", (_name, steps) => {
  const { unmount } = draw(steps(BECAUSE));
  expect(screen.getByRole("listitem")).toHaveTextContent(new RegExp("Title ?" + BECAUSE + " ?Do this\\."));
  expect(screen.getByText("main AWS account").tagName).toBe("B");
  unmount();
  draw(steps());
  expect(screen.getByText("Do this.")).toBeInTheDocument();
  expect(screen.queryByTestId("step-why")).toBeNull();
});

it("the box has its title and a paragraph for each text", () => {
  draw(<WhyBox text={["One.", BECAUSE]} />);
  const box = screen.getByRole("region", { name: WHY });
  expect(screen.getByRole("heading", { name: "Why you’re doing this" })).toBeInTheDocument();
  expect([...box.querySelectorAll("p")].map((p) => p.textContent)).toEqual(["One.", BECAUSE]);
  expect(screen.getByText("main AWS account").tagName).toBe("B");
});

it.each([[undefined], [""], [[]]])("without words there is no box: %j", (text) => {
  expect(draw(<WhyBox text={text} />).container).toBeEmptyDOMElement();
});
