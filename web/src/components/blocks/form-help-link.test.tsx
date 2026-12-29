import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Field, HelpLink } from "./form-kit";
import { cleanFields, FormView } from "./plugin-kit";
import type { PageDoc } from "@/lib/plugins";

// A link beside a field's help (contract section 4): one link to a page of AWS's own console, a tool's words and
// address read as untrusted. Made-up form, nothing asked of any address.
const USERS = "https://us-east-1.console.aws.amazon.com/iam/home#/users";
const form = (who: Record<string, unknown>, more: Record<string, unknown>[] = []): PageDoc => ({
  kind: "form", title: "Add access",
  fields: cleanFields([{ key: "who", label: "Who", kind: "text", required: true, help: "Search by name: a role or user in your account.", ...who },
    { key: "folder", label: "Folder", kind: "text", help: "Leave empty for the whole bucket." }, ...more]),
  submit: { label: "Show the plan", plan: { action: "grant" } },
});
const show = (who: Record<string, unknown>, more?: Record<string, unknown>[]) => render(<FormView doc={form(who, more)} onSubmit={() => {}} />);

describe("a link beside a field's help", () => {
  it("is drawn after the help, to AWS's page, in a new window that cannot reach back", () => {
    show({ help_link: { label: "Add a user or role in AWS", url: USERS } });
    const link = screen.getByRole("link", { name: /^Add a user or role in AWS/ });
    expect(link.getAttribute("href")).toBe(USERS);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link.textContent).toBe("Add a user or role in AWS (opens in a new window)");
    // After the help, in the same row; the box is still described by the help alone, and nothing else on the form is a link.
    const help = document.getElementById("pf-who-help")!;
    expect(help.textContent).toBe("Search by name: a role or user in your account.");
    expect(help.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(help.contains(link)).toBe(false);
    expect(screen.getByLabelText(/^Who/).getAttribute("aria-describedby")).toBe("pf-who-help");
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it.each([
    ["another site", "https://example.com/iam"],
    ["a look-alike site", "https://console.aws.amazon.com.example.com/iam"],
    ["a script", "javascript:alert(document.cookie)"],
    ["a script in capitals with a space before", " JaVaScRiPt:alert(1)"],
    ["a data address", "data:text/html,<script>alert(1)</script>"],
    ["plain http", "http://console.aws.amazon.com/iam"],
    ["an address read from the page's own", "//console.aws.amazon.com/iam"],
    ["a name before the site", "https://console.aws.amazon.com@example.com/"],
    ["a port", "https://console.aws.amazon.com:8443/"],
    ["a number", 7],
    ["an object", { href: USERS }],
    ["nothing", undefined],
  ])("shows the label as plain words, not a link, for %s", (_, url) => {
    show({ help_link: { label: "Add a user or role in AWS", url } });
    expect(screen.queryByRole("link")).toBeNull();
    expect(document.querySelector("a")).toBeNull();
    expect(screen.getByTestId("help-link-plain").textContent).toBe("Add a user or role in AWS");
    expect(document.body.innerHTML).not.toMatch(/javascript:|data:text|example\.com|href=/i);
    expect(document.getElementById("pf-who-help")!.textContent).toBe("Search by name: a role or user in your account.");
  });

  it("draws a tool's label as words only: no markup, and no other part of the link is used", () => {
    show({ help_link: { label: "<img src=x onerror=alert(1)><a href='https://example.com'>Add</a>", url: USERS, target: "_self", rel: "opener", onclick: "alert(1)", href: "https://example.com", download: "x", title: "t" } });
    const link = screen.getByRole("link");
    expect(link.textContent).toContain("<img src=x onerror=alert(1)>");
    expect(document.querySelector("img")).toBeNull();
    expect(document.querySelectorAll("a")).toHaveLength(1);
    expect([...link.attributes].map((a) => a.name).sort()).toEqual(["class", "href", "rel", "target"]);
    expect(link.getAttribute("href")).toBe(USERS);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("cuts a very long label with dots, and lets it wrap", () => {
    show({ help_link: { label: "Add a user or role in AWS ".repeat(400), url: USERS } });
    const link = screen.getByRole("link");
    expect(link.textContent!.length).toBeLessThan(120);
    expect(link.textContent).toContain("…");
    expect(link.className).toContain("[overflow-wrap:anywhere]");
    expect(link.className).not.toMatch(/truncate|line-clamp|whitespace-nowrap/);
  });

  it("keeps long help cut to two lines with \"more\", the link after it", async () => {
    const long = "Search by name for a group or person in the sign-in list, or a role or user in your AWS account, and then some more words. ".repeat(3).trim();
    show({ help: long, help_link: { label: "Add a user or role in AWS", url: USERS } });
    const help = document.getElementById("pf-who-help")!;
    await userEvent.click(within(help).getByRole("button", { name: "more" }));
    expect(within(help).getByRole("button", { name: "less" })).toBeTruthy();
    expect(help.textContent).toContain(long);
    expect(screen.getByRole("link", { name: /^Add a user or role in AWS/ })).toBeTruthy();
  });

  it("is drawn alone when the field has no help, and not at all without a label", () => {
    const first = show({ help: undefined, help_link: { label: "Add a user or role in AWS", url: USERS } });
    expect(screen.getByRole("link").getAttribute("href")).toBe(USERS);
    expect(document.getElementById("pf-who-help")).toBeNull();
    expect(screen.getByLabelText(/^Who/).getAttribute("aria-describedby")).toBeNull();
    first.unmount();
    for (const odd of [{ url: USERS }, { label: "", url: USERS }, { label: 7, url: USERS }, USERS, [{ label: "Add", url: USERS }], 7, null]) {
      const { unmount } = show({ help_link: odd });
      expect(screen.queryByRole("link")).toBeNull();
      expect(screen.queryByTestId("help-link-plain")).toBeNull();
      unmount();
    }
  });

  it("gives way, with the help, to what is wrong with the field", async () => {
    const onSubmit = vi.fn();
    render(<FormView doc={form({ help_link: { label: "Add a user or role in AWS", url: USERS } })} onSubmit={onSubmit} />);
    await userEvent.click(screen.getByRole("button", { name: "Show the plan" }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(document.getElementById("pf-who-err")).not.toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("is never among what the form sends", async () => {
    const onSubmit = vi.fn();
    render(<FormView doc={form({ help_link: { label: "Add a user or role in AWS", url: USERS } })} onSubmit={onSubmit} />);
    await userEvent.type(screen.getByLabelText(/^Who/), "ana");
    await userEvent.click(screen.getByRole("button", { name: "Show the plan" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(onSubmit.mock.calls[0])).not.toMatch(/help_link|console\.aws|Add a user/);
  });

  it("a field without one is drawn exactly as before", () => {
    show({});
    expect(screen.queryByRole("link")).toBeNull();
    const help = document.getElementById("pf-who-help")!;
    expect(help.parentElement!.className).toBe("flex min-w-0 flex-col gap-1");
  });

  it("checks the address where it is drawn, whoever hands it over", () => {
    render(<Field label="Who" id="w" help="Search by name." helpLink={{ label: "Add a user", url: "javascript:alert(1)" }}><input id="w" /></Field>);
    expect(document.querySelector("a")).toBeNull();
    render(<HelpLink link={{ label: "Open", url: "https://example.com/" }} />);
    expect(document.querySelector("a")).toBeNull();
    render(<HelpLink link={{ label: "Open", url: "https://signin.aws.amazon.com/signup?request_type=register" }} />);
    expect(document.querySelectorAll("a")).toHaveLength(1);
  });
});
