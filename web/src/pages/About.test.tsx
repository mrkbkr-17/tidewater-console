import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { About } from "./Services";

it("distinguishes set pins from the running console and handles missing metadata", () => {
  const info = { console: "1.0.0", set: "2026.12.2", parts: { "example-tool": "2.3.4" } };
  const view = render(<About info={{ ...info, channel: "edge" }} />);
  expect(screen.getByText(/Running console 1.0.0/)).toBeVisible();
  expect(screen.getByText(/2026.12.2 · Edge/)).toBeVisible();
  expect(screen.getByText("example-tool")).toBeVisible();
  expect(screen.getByText("2.3.4")).toBeVisible();
  view.rerender(<About info={{ ...info, channel: "stable" }} />);
  expect(screen.getByText(/Stable/)).toBeVisible();
  view.rerender(<About info={{ console: "1.0.0" }} />);
  expect(screen.getByText(/No release set/)).toBeVisible();
  view.rerender(<About info={{ console: "1.0.0", problem: "Unreadable" }} />);
  expect(screen.getByRole("alert")).toHaveTextContent("Unreadable");
});
