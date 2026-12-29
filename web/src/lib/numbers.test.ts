import { describe, expect, it } from "vitest";
import { NOT_A_NUMBER, readTyped } from "./numbers";

// Numbers typed in other number formats.
const AR = String.fromCodePoint(0x661, 0x662, 0x663);          // Arabic-Indic 123
const AR_DEC = String.fromCodePoint(0x661, 0x66b, 0x665);      // 1٫5
const FA = String.fromCodePoint(0x6f4, 0x6f2);                 // Eastern Arabic-Indic 42
const HI = String.fromCodePoint(0x967, 0x966, 0x966);          // Devanagari 100
const WIDE = String.fromCodePoint(0xff17, 0xff0e, 0xff15);     // full-width 7.5
const MINUS = String.fromCodePoint(0x2212) + "3";              // a real minus sign
const NBSP = String.fromCodePoint(0xa0), THIN = String.fromCodePoint(0x202f);

describe("readTyped", () => {
  it.each([["1500", 1500], ["1.5", 1.5], [" 42 ", 42], ["-2", -2], ["+7", 7], [".5", 0.5], ["5.", 5], ["1e3", 1000],
    ["1e+21", 1e21], ["-0", 0], ["0.125", 0.125], ["007", 7], ["1000.500", 1000.5], ["1.25", 1.25], ["1.2345", 1.2345]])("reads %j as %d", (t, n) => {
    expect(readTyped(t)).toEqual({ value: n });
  });

  it.each([["1,5", 1.5], ["0,25", 0.25], ["-3,75", -3.75], ["12,5", 12.5], ["1,2345", 1.2345], ["0,500", 0.5]])(
    "reads a decimal comma that can mean one thing only: %j is %d", (t, n) => {
      expect(readTyped(t)).toEqual({ value: n });
    });

  it.each([["1,234,567", 1234567], ["1.234.567", 1234567], ["1.234,5", 1234.5], ["1,234.5", 1234.5], ["1 000", 1000],
    ["1" + NBSP + "000", 1000], ["1" + THIN + "000,25", 1000.25], ["1'000", 1000], ["-1.234.567,89", -1234567.89]])(
    "reads thousands marks that can mean one thing only: %j is %d", (t, n) => {
      expect(readTyped(t)).toEqual({ value: n });
    });

  it.each([
    ["1,500", "write 1500, or 1.5 for the decimal (\"1,500\" can be read either way)"],
    ["1.500", "write 1500, or 1.5 for the decimal (\"1.500\" can be read either way)"],
    ["12.125", "write 12125, or 12.1250 for the decimal (\"12.125\" can be read either way)"],
    ["-1,000", "write -1000, or -1 for the decimal (\"-1,000\" can be read either way)"],
    ["1,250", "write 1250, or 1.25 for the decimal (\"1,250\" can be read either way)"],
  ])("asks again, with what to write, when one mark and three digits can be read two ways: %j", (t, why) => {
    expect(readTyped(t)).toEqual({ problem: why });
  });

  it.each([[AR, 123], [AR_DEC, 1.5], [FA, 42], [HI, 100], [WIDE, 7.5], [MINUS, -3]])(
    "reads other scripts' digits and marks: %j is %d", (t, n) => {
      expect(readTyped(t)).toEqual({ value: n });
    });

  it.each(["", "   ", "12abc", "abc", "0x10", "0b11", "0o7", "1e999", "Infinity", "NaN", "1..2", "1,,5", "--1", "1-", "1,5,5", "$5", "5%", "1,234.567.8", "1.234.5", "1,23,456", "1 00", null, undefined])(
    "refuses %j rather than send part of it", (t) => {
      expect(readTyped(t)).toEqual({ problem: NOT_A_NUMBER });
    });

  it("takes a number as it is", () => {
    expect(readTyped(3.25)).toEqual({ value: 3.25 });
    expect(readTyped(Number.NaN)).toEqual({ problem: NOT_A_NUMBER });
  });
});
