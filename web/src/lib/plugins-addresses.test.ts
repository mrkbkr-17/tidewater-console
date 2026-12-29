import { describe, expect, it } from "vitest";
import { formApi, linkUrl, pageApi } from "./plugins";

// An address a tool sends is asked for at that tool only: the browser tidies
// "../" away before the console's server sees it, so such an address is never turned into one of the console's.
const where = (api: string | null) => (api === null ? null : new URL(api, "http://console.test").pathname);
const OUT = ["../../lights/pages/lamps", "..", "../x", "a/../../../../signin/signout", "./a", "a//b", "a/", "", "%2e%2e/x", "%2E%2E%2Flights",
  "a%2f..%2f..", "a%5c..", "a\\..\\x", "a#b", "a b", "a\nb", "a%0ab", "a%00", "a%7f", "a%zz", "a%"];

describe("a tool's addresses as the console's own", () => {
  it("a form address that would leave the tool's forms is not asked for at all", () => {
    for (const rest of OUT) expect(formApi("harbor", "/v1/forms/" + rest), rest).toBeNull();
    for (const source of ["/v1/pages/boats", "/v2/forms/a", "v1/forms/a", "//evil.test/v1/forms/a", "http://evil.test/v1/forms/a"])
      expect(formApi("harbor", source), source).toBeNull();
    expect(formApi("harbor", undefined as unknown as string)).toBeNull();
  });
  it("a page address is held to the same rule", () => {
    for (const rest of OUT) expect(pageApi("harbor", "/v1/pages/" + rest), rest).toBeNull();
  });
  it("what is asked for stays under this tool, whatever the browser makes of it", () => {
    expect(formApi("harbor", "/v1/forms/new_boat")).toBe("/api/v1/plugins/harbor/forms/new_boat");
    expect(formApi("harbor", "/v1/forms/new_boat?from=../../lights")).toBe("/api/v1/plugins/harbor/forms/new_boat?from=../../lights");
    for (const api of [formApi("harbor", "/v1/forms/new_boat?from=../../lights"), pageApi("harbor", "/v1/pages/boats/row-1?next=/../x"),
      formApi("../lights", "/v1/forms/a"), pageApi("a/../../b", "/v1/pages/a")])
      expect(where(api)).toMatch(/^\/api\/v1\/plugins\/[^/]+\/(forms|pages)\/[^.]/);
    expect(where(formApi("../lights", "/v1/forms/a"))).toBe("/api/v1/plugins/..%2Flights/forms/a");
  });
  it("a link opens a web address only", () => {
    for (const url of ["javascript:alert(1)", "data:text/html,x", "//evil.test", "/app/", "http://u:p" + "@host.test/", "file:///etc/passwd", " http://a.test"])
      expect(linkUrl(url), url).toBeNull();
    expect(linkUrl("https://docs.test/a")).toBe("https://docs.test/a");
  });
});
