import { describe, expect, it } from "vitest";
import type { PluginInfo } from "@/lib/plugins";
import { offers } from "./state";

const tool = (more: object) => ({ id: "ledger", name: "Ledger", section: { label: "Ledger" }, setup_page: true, setup_steps: [], ...more }) as unknown as PluginInfo;
const said = { tools: { ledger: { on: false, name: "Ledger" } } };

describe("a tool with a page of its own and no step, such as Costs", () => {
  it("can be turned on in the setup, under the name the server says", () => {
    expect(offers([tool({})], said)).toEqual([{ id: "ledger", name: "Ledger", line: "", step: "turn-on", on: false, page: true, own: true }]);
  });
  it("with a step it is as every other tool; with neither it is not offered", () => {
    expect(offers([tool({ setup_steps: [{ id: "turn-on" }] })], said)[0].own).toBeUndefined();
    expect(offers([tool({ setup_page: false })], said)).toEqual([]);
  });
});
