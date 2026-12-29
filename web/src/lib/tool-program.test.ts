import { describe, expect, it } from "vitest";
import { fullName, programName, programOf } from "./tool-program";

describe("the name of the program on this computer", () => {
  it.each([["Amazon S3", "Tidewater for Amazon S3"], ["AWS Lambda", "Tidewater for AWS Lambda"], ["Ledger", "Ledger"], ["Tidewater for Amazon EC2", "Tidewater for Amazon EC2"], ["Fans", "Fans"], ["constructor", "constructor"]])(
    "%s is %s", (shown, program) => expect(programName(shown)).toBe(program));
  it("is said in full where it stands alone", () => {
    expect(["ledger", "ec2", "Tidewater for Amazon S3"].map(fullName)).toEqual(["Tidewater Ledger", "Tidewater for Amazon EC2", "Tidewater for Amazon S3"]);
  });
  it("goes by the tool's id, whatever the tool calls itself", () => {
    expect(programOf({ id: "buckets", name: "S3 buckets", section: { label: "S3" } })).toBe("Tidewater for Amazon S3");
    expect(programOf({ id: "ledger", name: "Costs" })).toBe("Ledger");
    expect(programOf({ id: "fans", name: "Fan control", section: { label: "Fans" } })).toBe("Fans");
    expect(programOf({ id: "fans" })).toBe("fans");
  });
});
