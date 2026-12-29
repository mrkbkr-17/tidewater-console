import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Said } from "@/components/ui/said";
import { localTimes, splitTimes } from "@/lib/said-times";

const AT = Date.UTC(2026, 11, 24, 5, 21);
const was = process.env.TZ;

// A tool's times inside its sentences, read by a person in New York (UTC-5 in December).
describe("times inside a tool's words", () => {
  beforeEach(() => { process.env.TZ = "America/New_York"; vi.useFakeTimers({ now: AT + 60_000 }); });
  afterEach(() => { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; vi.useRealTimers(); });

  it("shows them as the console's own times", () => {
    expect(localTimes("Read 2026-12-24 05:21 UTC. No servers yet.")).toBe("Read Dec 24 00:21. No servers yet.");
    expect(localTimes("Read 2026-12-24T05:21:09Z, next (2026-12-24T06:21:00+00:00)")).toBe("Read Dec 24 00:21, next (Dec 24 01:21)");
    expect(localTimes("Since 2026-12-24 05:21 GMT")).toBe("Since Dec 24 00:21");
    expect(localTimes("2026-12-24T05:21:00Z")).toBe("Dec 24 00:21");
  });

  it("keeps the exact UTC time on hover", () => {
    render(<p data-testid="p"><Said text="Read 2026-12-24 05:21 UTC." /></p>);
    expect(screen.getByTestId("p")).toHaveTextContent("Read Dec 24 00:21.");
    expect(screen.getByText("Dec 24 00:21")).toHaveAttribute("title", "Dec 24 2026 00:21 EST (your time) · Dec 24 2026 05:21 UTC");
  });

  it.each([
    "report-2026-12-24T05:21:00Z.csv", "s3://logs/2026-12-24T05:21:00Z/a", "backup 2026-12-24T05:21:00Z.tar", "aws ec2 wait 2026-12-24T05:21:00Z",
    "Run it with --start-time 2026-12-24T05:21:00Z", "at=2026-12-24T05:21:00Z", "Named `x 2026-12-24T05:21:00Z y` here", "2026-12-24", "On 2026-12-24", "At 2026-12-24 05:21",
    "At 05:21 UTC", "2026-13-44 05:21 UTC", "", "No servers yet",
  ])("leaves %j as sent", (s) => { expect(splitTimes(s).join("")).toBe(s); });
});
