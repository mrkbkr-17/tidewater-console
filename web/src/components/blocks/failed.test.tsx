import { describe, expect, it } from "vitest";
import { failedWords } from "./plugin-kit";

// A failed change reads as a plain sentence; the operation names and error codes stay under Details.
describe("failed change words", () => {
  it("says a missing permission plainly, and whether anything changed", () => {
    const denied = { status: "failed", result: { calls: [{ operation: "PutBucketMetricsConfiguration", ok: false, error: "AccessDenied" }] } };
    expect(failedWords(denied)).toBe("The cloud refused this change: the tool is not allowed to do it yet (a missing permission). Nothing was changed.");
    const half = { status: "failed", result: { calls: [{ operation: "A", ok: true }, { operation: "B", ok: false, error: "Boom" }] } };
    expect(failedWords(half)).toBe("The change did not go through. One step went through before it stopped; see Details.");
  });

  it("does not say that nothing was changed when the tool sent neither words nor a list of its calls", () => {
    const unknown = "The change did not go through. The tool did not say whether anything was changed. Look at the page before you try again.";
    for (const answer of [{ status: "failed" }, { status: "error", result: null }, { status: "failed", result: {} }]) expect(failedWords(answer)).toBe(unknown);
    expect(failedWords({ status: "failed", result: { calls: [] } })).toBe("The change did not go through. Nothing was changed.");
  });
});
