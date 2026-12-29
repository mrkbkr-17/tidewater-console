import { describe, expect, it } from "vitest";
import { firstName } from "./person";

describe("firstName", () => {
  it.each([["Sam Rivera", "Sam"], ["  Ana  Maria Ruiz", "Ana"], ["Zoë", "Zoë"], ["Jean-Luc Martin", "Jean-Luc"], ["O’Neil Shaw", "O’Neil"], ["李 雷", "李"]])("%s is greeted as %s", (name, first) => {
    expect(firstName(name)).toBe(first);
  });
  it.each(["sam@example.com", "Sam sam@example.com", "sam.rivera", "srivera2", "906766d2-1111-2222-3333-444455556666", "", "  "])("%s is no name to greet by", (name) => {
    expect(firstName(name)).toBeUndefined();
  });
  it("says nothing before the person is known", () => expect(firstName(undefined)).toBeUndefined());
});
