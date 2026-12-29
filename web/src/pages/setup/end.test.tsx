import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt } from "@/components/blocks/ops-testkit";
import { toolsStandIn } from "@/pages/setup/tools/stand-in";
import { AWS_ON } from "./AwsOnBox";
import { AS_YOURSELF, STILL_ADMIN } from "./end";

// The last page's ways out: the admin account goes on through AWS's ordinary sign-in, everybody else to Home.

const went = vi.fn();
beforeEach(() => { sessionStorage.clear(); localStorage.clear(); went.mockReset(); vi.stubGlobal("location", new Proxy(window.location, { get: (t, k) => (k === "assign" ? went : typeof t[k as keyof Location] === "function" ? (t[k as keyof Location] as () => unknown).bind(t) : t[k as keyof Location]) })); });
afterEach(() => vi.unstubAllGlobals());

function end(identity: string, on: boolean, person = "Alex Rivera") {
  const side = toolsStandIn({ picked: ["ec2"] });
  side.box.on.add("ec2");
  mockApi({ ...side.answers, "/api/v1/me": { ...ADMIN_ME, identity },
    "/api/v1/signin-choice": { choice: on ? "aws" : "password", aws_ready: on, on, person: on ? person : "", from_settings: false, problem: "", next: "/app/first-run#start", first_setup: false } });
  openAt("/first-run#on");
}

it.each([["owner", true, true], ["owner", false, false], ["identity-center", true, false]] as const)("%s, AWS sign-in on: %s", async (identity, on, aws) => {
  end(identity, on);
  fireEvent.click(await screen.findByRole("button", { name: aws ? "Open Tidewater as Alex Rivera" : "Open Tidewater" }));
  if (aws) await waitFor(() => expect(went).toHaveBeenCalledWith(AS_YOURSELF));
  else { await waitFor(() => expect(window.location.pathname).toMatch(/^\/app\/?$/)); expect(went).not.toHaveBeenCalled(); }
});

it("the console's name at the top leads out the same way", async () => {
  end("owner", true);
  await screen.findByRole("button", { name: "Open Tidewater as Alex Rivera" });
  fireEvent.click(screen.getByRole("banner").querySelector("a")!);
  await waitFor(() => expect(went).toHaveBeenCalledWith(AS_YOURSELF));
});

it("the admin account is told who goes on, with the line about the password under the button; without a name from AWS the button names nobody", async () => {
  end("owner", true, "");
  const button = await screen.findByRole("button", { name: "Open Tidewater" });
  const above = await screen.findByText(STILL_ADMIN), under = screen.getByText(AWS_ON.line);
  expect(above.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(button.compareDocumentPosition(under) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("somebody signed in with AWS is not told that they are on the admin account", async () => {
  end("identity-center", true);
  expect(await screen.findByText(new RegExp(AWS_ON.line))).toBeVisible();
  expect(screen.queryByText(STILL_ADMIN)).toBeNull();
});
