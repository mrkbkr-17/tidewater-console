import { expect, it } from "vitest";
import { toolState, type CatalogTool } from "./tool-catalog";

it("a state this console does not know is said as it came, also one named like something every object has", () => {
  expect(toolState("installed")).toEqual(["ok", "Plugged in"]);
  for (const odd of ["resting", "constructor", "toString"]) expect(toolState(odd as CatalogTool["state"])).toEqual(["muted", odd]);
  expect(toolState("" as CatalogTool["state"])).toEqual(["muted", "Not known"]);
});
