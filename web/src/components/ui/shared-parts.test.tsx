import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AxisLines, PointedWords, SmallTrend, usePointed } from "@/components/blocks/charts";
import { ShowMore } from "@/components/blocks/list-search";
import { AmberBox } from "@/components/ui/amber-box";
import { ButtonRow } from "@/components/ui/button-row";
import { ChoiceBoxes } from "@/components/ui/choice-boxes";
import { CopyTextButton } from "@/components/ui/copy-box";
import { Folded, FoldedText } from "@/components/ui/folded";
import { Labels } from "@/components/ui/labels";
import { ListPages } from "@/components/ui/list-pages";
import { PageTitle } from "@/components/ui/page-title";
import { Progress } from "@/components/ui/progress";
import { RoundFilter } from "@/components/ui/round-filter";
import { SearchField } from "@/components/ui/search-field";
import { WordSwitch } from "@/components/ui/word-switch";
import * as copying from "@/lib/copy";

// The parts that several pages share: what each option does. How they look on a page is held by the tests of the pages.

describe("the search field", () => {
  function Box({ first = "", ...rest }: { first?: string } & Partial<Parameters<typeof SearchField>[0]>) {
    const [v, set] = useState(first);
    return <SearchField placeholder="Search names" {...rest} value={v} onChange={set} />;
  }
  it("is named by its own words, or by a label elsewhere", () => {
    const { container } = render(<><Box label="Search the list" /><label htmlFor="who">Find a person</label><Box id="who" picture={false} /></>);
    expect(screen.getByRole("searchbox", { name: "Search the list" })).toHaveAttribute("maxlength", "200");
    expect(screen.getByRole("searchbox", { name: "Find a person" })).toBeInTheDocument();
    expect(container.querySelectorAll("svg")).toHaveLength(1);
  });
  it("empties with its button and with Escape, which then closes nothing around it", () => {
    const around = vi.fn();
    render(<div onKeyDown={around}><Box first="orders" clear /></div>);
    const box = screen.getByRole("searchbox");
    expect(box).toHaveAttribute("data-own-escape");
    fireEvent.keyDown(box, { key: "Escape" });
    expect(box).toHaveValue("");
    expect(around).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Escape" });
    expect(around).toHaveBeenCalledTimes(1);
    fireEvent.change(box, { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Clear the words" }));
    expect(box).toHaveValue("");
  });
  it("without `clear` has no button and leaves Escape alone", () => {
    render(<Box first="orders" />);
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape" });
    expect(screen.getByRole("searchbox")).toHaveValue("orders");
    expect(screen.queryByRole("button")).toBeNull();
  });
});

it("the list foot switches off the way that is not there, and one page has none", () => {
  const next = vi.fn(), { rerender } = render(<ListPages words="1 to 10 of 73" next={next} says="status" after="Together $3" />);
  expect(screen.getByRole("status")).toHaveTextContent("1 to 10 of 73");
  expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(next).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Together $3")).toBeInTheDocument();
  rerender(<ListPages words="All 3" one says="polite" />);
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByText("All 3")).toHaveAttribute("aria-live", "polite");
});

it("the round button says whether it is picked, and its count with or without commas", () => {
  const press = vi.fn();
  render(<><RoundFilter on press={press} count={1240}>All</RoundFilter><RoundFilter on={false} press={press} count={1240} commas={false}>Up</RoundFilter><RoundFilter on={false} press={press} count={null}>Off</RoundFilter></>);
  fireEvent.click(screen.getByRole("button", { name: "All 1,240", pressed: true }));
  expect(press).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Up 1240", pressed: false })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Off" })).toBeInTheDocument();
});

it.each(["row", "tile", "box", "link"] as const)("a closed part (%s) draws what is in it only while it is open", (look) => {
  render(<Folded title="Steps" look={look}>Stop it</Folded>);
  const button = screen.getByRole("button", { name: "Steps", expanded: false }), body = document.getElementById(button.getAttribute("aria-controls")!)!;
  expect(body).toBeEmptyDOMElement();
  expect(body).toHaveAttribute("hidden");
  expect(body.className).toBe("");
  fireEvent.click(button);
  expect(body).toHaveTextContent("Stop it");
  expect(body).not.toHaveAttribute("hidden");
});
it("folded text is the browser's own fold", () => {
  const { container } = render(<FoldedText title="Details" body="mt-2" open>Words</FoldedText>);
  expect(container.querySelector("details[open] > div.mt-2")).toHaveTextContent("Words");
});

describe("a page's title", () => {
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
  const page = (title: string, more: object = {}, moved = true) => (
    <QueryClientProvider client={client}><MemoryRouter initialEntries={[{ pathname: "/", state: { moved } }]}><button>Pressed</button><PageTitle title={title} lead="A line" beside={<button>Help</button>} {...more} /></MemoryRouter></QueryClientProvider>
  );
  it("takes the keyboard after a press that led here, and again at another title only where asked", () => {
    const { rerender } = render(page("Install", { eachTitle: false }));
    expect(screen.getByRole("heading", { name: "Install" })).toHaveFocus();
    screen.getByText("Pressed").focus();
    rerender(page("Installed", { eachTitle: false }));
    expect(screen.getByText("Pressed")).toHaveFocus();
    rerender(page("Installed", { eachTitle: true }));
    rerender(page("All done", { eachTitle: true }));
    expect(screen.getByRole("heading", { name: "All done" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Help" })).toBeInTheDocument();
  });
  it("leaves the keyboard alone on a page that was opened by its address", () => {
    render(page("Install", {}, false));
    expect(screen.getByRole("heading", { name: "Install" })).not.toHaveFocus();
  });
});

it("a row of buttons, labels with values, and the amber box hold what they are given", () => {
  render(<><ButtonRow phone="pair" end><button>Back</button></ButtonRow><AmberBox title="Old" alert>Since noon</AmberBox>{(["ends", "wrap", "side", "columns"] as const).map((look) => <Labels key={look} look={look} rows={[["Who", "An admin"]]} />)}</>);
  expect(screen.getByRole("button", { name: "Back" }).parentElement).toHaveClass("justify-end");
  expect(screen.getByRole("alert")).toHaveTextContent("OldSince noon");
  expect(screen.getAllByRole("term")).toHaveLength(4);
  expect(screen.getAllByRole("definition")[3]).toHaveTextContent("An admin");
});

describe("the choice boxes", () => {
  const two = [{ value: "a", title: "Read only", text: "It changes nothing.", more: <p>Levels</p> }, { value: "b", title: "Not now", off: true }] as const;
  it("pick one, and show what belongs to the picked one", () => {
    const pick = vi.fn(), { rerender } = render(<ChoiceBoxes name="c" label="Which" picked={[]} onPick={pick} options={two} />);
    const first = screen.getByRole("radio", { name: "Read only" });
    expect(first).toHaveAccessibleDescription("It changes nothing.");
    expect(screen.getByRole("radio", { name: "Not now" })).toBeDisabled();
    fireEvent.click(first);
    expect(pick).toHaveBeenCalledWith("a");
    expect(screen.queryByText("Levels")).toBeNull();
    rerender(<ChoiceBoxes name="c" label="Which" picked={["a"]} onPick={pick} options={two} />);
    expect(screen.getByText("Levels")).toBeInTheDocument();
  });
  it("can be ticked, say what is wrong, and be named by all their words", () => {
    render(<ChoiceBoxes id="f" name="c" label="Which" kind="checkbox" look="plain" wrong="f-err" picked={["a"]} onPick={() => {}} options={two} />);
    expect(screen.getByRole("group", { name: "Which" })).toHaveAttribute("aria-describedby", "f-err");
    expect(screen.getByRole("checkbox", { name: /Read only.*It changes nothing/ })).toBeChecked();
  });
});

it("the bar gives no number while nobody knows how much there is", () => {
  const { rerender } = render(<Progress label="File" done={3} of={null} />);
  expect(screen.getByRole("progressbar")).not.toHaveAttribute("aria-valuenow");
  rerender(<Progress label="File" done={3} of={4} smooth={false} />);
  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "3");
  expect(screen.getByRole("progressbar").firstElementChild).toHaveStyle({ width: "75%" });
});

it("the switch marks one word and tells of a press", () => {
  const to = vi.fn();
  render(<WordSwitch label="Show" look="soft" wrap items={[{ key: "size", label: "Size" }, { key: "cost", label: "Cost" }]} value="size" onChange={to} />);
  expect(screen.getByRole("button", { name: "Size", pressed: true })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Cost" }));
  expect(to).toHaveBeenCalledWith("cost");
});

it("the copy button tells when it is copied, and says what to press when the browser allows none", async () => {
  const done = vi.fn(), copy = vi.spyOn(copying, "copyText").mockResolvedValueOnce("copied").mockResolvedValueOnce("selected");
  render(<CopyTextButton text="the words" label="Copy the message" done={done} />);
  fireEvent.click(screen.getByRole("button", { name: "Copy the message" }));
  await vi.waitFor(() => expect(done).toHaveBeenCalledTimes(1));
  expect(copy.mock.calls[0][0]).toBe("the words");
  fireEvent.click(screen.getByRole("button", { name: "Copy the message" }));
  expect(await screen.findByRole("status")).toHaveTextContent("press Ctrl+C");
  expect(done).toHaveBeenCalledTimes(1);
  copy.mockRestore();
});

describe("the chart's parts", () => {
  const box = { width: 100, height: 40, foot: 4, free: 8 };
  it("a trend line keeps its gaps, and says so when it has too little to draw", () => {
    const { rerender, container } = render(<SmallTrend data={[1, 2, null, 3, null, 4, 5]} colour="red" label="Trend" box={box} fill={0.2} last />);
    expect(container.querySelectorAll('path[stroke="red"]:not([data-testid])')).toHaveLength(1);
    expect(screen.getAllByTestId("chart-dot")).toHaveLength(2);   // the reading alone, and the newest
    rerender(<SmallTrend data={[1, 2]} colour="red" label="Trend" box={{ ...box, level: 3 }} />);
    expect(screen.getByTestId("kpi-warn")).toBeInTheDocument();
    rerender(<SmallTrend data={[1, null]} colour="red" label="Trend" box={box} />);
    expect(screen.getByTestId("no-trend")).toBeInTheDocument();
  });
  it("the pointer finds its column, and the words stand on the side with more room", () => {
    function Chart() {
      const { at, over, beside } = usePointed(4, 20, 100);
      return <div data-testid="chart" {...over}>{at !== null && <PointedWords title={`Column ${at}`} style={beside()} />}</div>;
    }
    render(<Chart />);
    const chart = screen.getByTestId("chart"), point = (clientX: number) => fireEvent(chart, new MouseEvent("pointermove", { bubbles: true, clientX }));
    point(45);
    expect(screen.getByText("Column 1").parentElement).toHaveStyle({ left: "60px" });
    point(85);
    expect(screen.getByText("Column 3").parentElement).toHaveStyle({ right: "20px" });
    point(5);
    expect(chart).toBeEmptyDOMElement();
  });
  it("the scale has a line at zero and at each step", () => {
    const { container } = render(<svg><AxisLines max={25} step={10} left={20} width={100} y={(v) => 50 - v} say={(v) => `$${v}`} /></svg>);
    expect([...container.querySelectorAll("text")].map((t) => t.textContent)).toEqual(["$0", "$10", "$20"]);
  });
});

it("keep a size of the theme beside their colour, which `cn` would drop", () => {
  render(<><ListPages words="1 to 10" size="text-caption" testId="foot" /><FoldedText title="More" summary="text-caption text-muted">x</FoldedText><Folded look="link" title="Details">x</Folded></>);
  expect(screen.getByTestId("foot")).toHaveClass("text-caption", "text-muted");
  expect(screen.getByText("More")).toHaveClass("text-caption", "text-muted");
  expect(screen.getByRole("button", { name: "Details" })).toHaveClass("text-caption", "text-accent");
});
it("a switch that scrolls stays on one line", () => {
  render(<WordSwitch scroll look="soft" label="Split" items={[{ key: "a", label: "By boat" }, { key: "b", label: "By pier" }]} value="a" onChange={() => {}} />);
  expect(screen.getByRole("group", { name: "Split" })).toHaveClass("overflow-x-auto", "w-fit");
});
it("Show more says how many come next, and is gone once all are drawn", () => {
  const press = vi.fn(), { rerender } = render(<ShowMore left={250} press={press} className="pt-3" />);
  fireEvent.click(screen.getByRole("button", { name: "Show 200 more of 250" }));
  expect(press).toHaveBeenCalledTimes(1);
  rerender(<ShowMore left={0} press={press} className="pt-3" />);
  expect(screen.queryByRole("button")).toBeNull();
});
