import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { leave } from "@/lib/aws-window";
import { AwsList, createSteps, Download, OpenPage, openSteps } from "./AwsSteps";
import { NextButton } from "./turn";
import type { Way } from "./way";
import { A } from "./words";

// The one rule of the blue button (turn.tsx): the next one to press, in the order of the steps, then the page's own next button.

const ACCOUNT = "444455556666", AWS = "https://us-east-1.console.aws.amazon.com/cloudformation/home", PORTAL = "https://harbor.awsapps.com/start";
const plain = { kind: "page", page: AWS, open: AWS } as unknown as Way, both = { ...plain, kind: "both", open: PORTAL + "/#/console" } as unknown as Way, portal = { ...plain, kind: "portal", portal: PORTAL } as unknown as Way;
const blue = () => [...document.querySelectorAll("button, a")].filter((b) => b.classList.contains("bg-accent")).map((b) => b.textContent);
const press = (name: string | RegExp) => userEvent.click(screen.getByRole(screen.queryByRole("link", { name }) ? "link" : "button", { name }));

beforeEach(() => { vi.spyOn(leave, "tab").mockReturnValue({ to: () => undefined, shut: () => undefined } as unknown as ReturnType<typeof leave.tab>); });

function Page({ way = plain, saved = false, next, before }: { way?: Way; saved?: boolean; next?: { ready?: boolean; waits?: boolean }; before?: () => Promise<string> }) {
  const [has, setHas] = useState(saved);
  return <><AwsList steps={[...openSteps(way, { page: "create-stack", account: ACCOUNT, before }),
    ...createSteps({ region: "us-east-1", stack: "tidewater", file: <Download words="Download" again="Download again" has={has} get={() => setHas(true)} /> })]} />
    {next && <NextButton {...next} disabled={next.waits}>Next</NextButton>}<Button>Back</Button></>;
}
const OPEN = A.button["create-stack"];

describe("the blue button", () => {
  it("is AWS's first, then the download, then none; a pressed one still works", async () => {
    render(<Page />);
    expect(blue()).toEqual([OPEN]);
    await press(OPEN);
    expect(blue()).toEqual(["Download"]);
    expect(document.activeElement).toHaveTextContent(OPEN);   // the keyboard stays where it was
    await press("Download");
    expect(blue()).toEqual([]);
    await press(OPEN);
    expect(blue()).toEqual([]);
    expect(leave.tab).toHaveBeenCalledTimes(2);
  });

  it("stays the first unpressed one when they are pressed out of order", async () => {
    render(<Page />);
    await press("Download");
    expect(blue()).toEqual([OPEN]);
    await press(OPEN);
    expect(blue()).toEqual([]);
  });

  it("a file saved in an earlier visit counts once step 1 was pressed", async () => {
    render(<Page saved next={{}} />);
    expect(blue()).toEqual([OPEN]);
    await press(OPEN);
    expect(blue()).toEqual(["Next"]);
  });

  it("a button that asks the server first counts when AWS was opened, not when the server gave no page", async () => {
    let to = "";
    render(<Page before={async () => to} />);
    await press(OPEN);
    expect(blue()).toEqual([OPEN]);
    to = AWS;
    await press(OPEN);
    expect(blue()).toEqual(["Download"]);
  });

  it("the portal comes first, then AWS's page", async () => {
    render(<Page way={portal} />);
    expect(blue()).toEqual([A.portal.open]);
    await press(A.portal.open);
    expect(blue()).toEqual([OPEN]);
    await press(OPEN);
    expect(blue()).toEqual(["Download"]);
  });

  it("a folded button is never blue, also with the fold open, and counts for its step's own", async () => {
    render(<Page way={both} />);
    const fold = screen.getByText(A.notShown.title).closest("details")!;
    expect(blue()).toEqual([OPEN]);
    await userEvent.click(screen.getByText(A.notShown.title));
    fold.open = true;
    expect(blue()).toEqual([OPEN]);
    await userEvent.click(fold.querySelector("a")!);
    expect(blue()).toEqual(["Download"]);
  });

  it("the page's next button: grey while it can't be pressed, blue at once when what it needs is here", () => {
    const one = render(<Page next={{ waits: true }} />);
    expect(blue()).toEqual([OPEN]);
    one.rerender(<Page next={{ ready: true }} />);
    expect(blue()).toEqual(["Next"]);
  });

  it("another page to open is not pressed yet, and a button beside the steps is never blue", async () => {
    const one = render(<><OpenPage href={AWS} words="One" /><OpenPage href={PORTAL} words="Beside" aside /></>);
    await press("One");
    expect(blue()).toEqual([]);
    one.rerender(<><OpenPage href={AWS + "?b"} words="One" /><OpenPage href={PORTAL} words="Beside" aside /></>);
    expect(blue()).toEqual(["One"]);
  });

  it("a dialog has an order of its own", () => {
    render(<><Page /><Sheet open onOpenChange={() => undefined} title="Help"><OpenPage href={PORTAL} words="In the dialog" /></Sheet></>);
    expect(blue().sort()).toEqual([OPEN, "In the dialog"].sort());
  });
});
