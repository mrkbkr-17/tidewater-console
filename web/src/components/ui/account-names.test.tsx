import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, test, vi } from "vitest";
import { AccountNames } from "./account-names";

const bold = (children: ReactNode) => {
  const { container } = render(<p><AccountNames>{children}</AccountNames></p>);
  return { words: container.textContent, bold: [...container.querySelectorAll("b")].map((b) => b.textContent) };
};

test("the two names are bold in a sentence, and its words stay as they are", () => {
  const words = "Sign in to your main AWS account, not the Tidewater AWS account.";
  expect(bold(words)).toEqual({ words, bold: ["main AWS account", "Tidewater AWS account"] });
  expect(bold("Sign in to AWS. You have two AWS accounts.").bold).toEqual([]);
});

test("also in a sentence with a color or a number in it, and React has nothing to say about keys", () => {
  const said = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(bold(<><span className="text-muted">It isn’t the Tidewater AWS account, <i>4444</i>.</span> Yes.</>)).toEqual({ words: "It isn’t the Tidewater AWS account, 4444. Yes.", bold: ["Tidewater AWS account"] });
  expect(said).not.toHaveBeenCalled();
  said.mockRestore();
});

test("a button and what is bold already keep their own look", () => {
  expect(bold(<><button type="button">Next: your main AWS account</button><b>main AWS account</b></>).bold).toEqual(["main AWS account"]);
});
