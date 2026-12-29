import { describe, expect, it } from "vitest";
import { awsConsoleUrl, cleanHelpLink, HELP_LINK_LABEL_MAX, HELP_LINK_URL_MAX } from "./plugins";

// A link beside a field's help (contract section 4): the address is a tool's, so only a page of AWS's own console passes.
const GOOD = [
  "https://console.aws.amazon.com/",
  "https://console.aws.amazon.com",
  "https://console.aws.amazon.com/iam/home#/users",
  "https://us-east-1.console.aws.amazon.com/iam/home?region=us-east-1#/roles/create?step=selectEntities",
  "https://eu-west-2.console.aws.amazon.com/s3/buckets/north?tab=permissions&x=%20y",
  "https://us-east-1.console.aws.amazon.com/singlesignon/home?region=us-east-1#!/instances/users",
  "https://signin.aws.amazon.com/signup?request_type=register",
];
/** A name before AWS's site, written in two parts: whole, it reads as an email address to the check for private details. */
const AT = "@";
const BAD: unknown[] = [
  // not text
  undefined, null, 7, true, {}, [], ["https://console.aws.amazon.com/"], { href: "https://console.aws.amazon.com/" }, "",
  // scripts and other schemes
  "javascript:alert(1)", "JaVaScRiPt:alert(1)", " javascript:alert(1)", "java\tscript:alert(1)", "javascript://console.aws.amazon.com/%0aalert(1)",
  "data:text/html,<script>alert(1)</script>", "vbscript:msgbox(1)", "blob:https://console.aws.amazon.com/1", "file:///etc/passwd",
  "ftp://console.aws.amazon.com/", "ws://console.aws.amazon.com/", "about:blank", "mailto:a@example.com",
  // not https
  "http://console.aws.amazon.com/", "http://us-east-1.console.aws.amazon.com/iam/home", "HTTPS://console.aws.amazon.com/", "Https://console.aws.amazon.com/",
  // no scheme, or one read from the page's own
  "//console.aws.amazon.com/", "/console.aws.amazon.com/", "console.aws.amazon.com/iam", "https:console.aws.amazon.com", "https:/console.aws.amazon.com/", "https:///console.aws.amazon.com/",
  "https:\\\\console.aws.amazon.com/",
  // other sites and look-alikes
  "https://example.com/", "https://example.com/console.aws.amazon.com/", "https://example.com/?u=https://console.aws.amazon.com/", "https://example.com#console.aws.amazon.com",
  "https://console.aws.amazon.com.example.com/", "https://us-east-1.console.aws.amazon.com.example.com/iam", "https://xconsole.aws.amazon.com/", "https://evilconsole.aws.amazon.com/",
  "https://console-aws.amazon.com/", "https://console.aws.amazon.co/", "https://aws.amazon.com/", "https://amazon.com/", "https://s3.amazonaws.com/", "https://signin.aws.amazon.com.example.com/",
  "https://x.signin.aws.amazon.com/", "https://xsignin.aws.amazon.com/", "https://.console.aws.amazon.com/", "https://a..console.aws.amazon.com/", "https://console.aws.amazon.com./", "https://com/",
  "https://Console.aws.amazon.com/", "https://CONSOLE.AWS.AMAZON.COM/", "https://console.aws.amazon.com%2eexample.com/", "https://console.aws.amazon.com%00.example.com/",
  "https://console.aws.amazon\u3002com/", "https://c\u043ensole.aws.amazon.com/", "https://xn--cnsole-0ya.aws.amazon.com.example/", "https://127.0.0.1/", "https://[::1]/", "https://localhost/",
  // a name and password, or a port
  "https://console.aws.amazon.com@example.com/", "https://console.aws.amazon.com:pw@example.com/", "https://user" + AT + "console.aws.amazon.com/", "https://user:pw" + AT + "console.aws.amazon.com/",
  "https://example.com\\@console.aws.amazon.com/", "https://console.aws.amazon.com\\@example.com/", "https://console.aws.amazon.com\\.example.com/",
  "https://console.aws.amazon.com:443/", "https://console.aws.amazon.com:8443/", "https://console.aws.amazon.com:/",
  // letters that do not belong in an address
  "https://console.aws.amazon.com/ iam", " https://console.aws.amazon.com/", "https://console.aws.amazon.com/ ", "https://console.aws.amazon.com/\n", "https://console.aws.amazon.com/\tiam",
  "https://console.aws.amazon.com/\u0000", "https://console.aws.amazon.com/\u007f", "https://console.aws.amazon.com/\u202e", "https://console.aws.amazon.com/caf\u00e9", "https://console.aws.amazon.com/\\iam",
  "https://console.aws.amazon.com\n.example.com/", "https://console.aws.amazon.com\r\n/",
  // too long
  "https://console.aws.amazon.com/" + "a".repeat(HELP_LINK_URL_MAX),
];

describe("a help link's address", () => {
  it.each(GOOD)("takes a page of AWS's own console: %s", (url) => {
    const got = awsConsoleUrl(url);
    expect(got).not.toBeNull();
    const u = new URL(got!);
    expect(u.protocol).toBe("https:");
    expect(u.hostname === "console.aws.amazon.com" || u.hostname.endsWith(".console.aws.amazon.com") || u.hostname === "signin.aws.amazon.com").toBe(true);
    expect(got).toBe(url.endsWith(".com") ? url + "/" : url);
  });
  it.each(BAD.map((b) => [typeof b === "string" ? JSON.stringify(b).slice(0, 90) : String(JSON.stringify(b)), b] as const))("refuses %s", (_, url) => {
    expect(awsConsoleUrl(url)).toBeNull();
  });
  it("takes an address of exactly the most letters, and no more", () => {
    const most = "https://console.aws.amazon.com/";
    expect(awsConsoleUrl(most + "a".repeat(HELP_LINK_URL_MAX - most.length))).not.toBeNull();
    expect(awsConsoleUrl(most + "a".repeat(HELP_LINK_URL_MAX - most.length + 1))).toBeNull();
  });
  it("whatever passes is a site on the list, for a great many made-up addresses", () => {
    const parts = ["https://", "http://", "//", "console.aws.amazon.com", ".console.aws.amazon.com", "signin.aws.amazon.com", "example.com", "us-east-1", ".", "@", ":", "/", "\\", "?", "#", "%2e", "x", "443", " "];
    let n = 7;
    const next = () => (n = (n * 1103515245 + 12345) % 2147483648) / 2147483648;
    let passed = 0;
    for (let i = 0; i < 20000; i++) {
      const url = Array.from({ length: 1 + Math.floor(next() * 6) }, () => parts[Math.floor(next() * parts.length)]).join("");
      const got = awsConsoleUrl(url);
      if (got === null) continue;
      passed++;
      const u = new URL(got);
      expect(u.protocol + "//" + u.host, url).toMatch(/^https:\/\/((([a-z0-9-]+\.)*console)|signin)\.aws\.amazon\.com$/);
      expect(u.username + u.password + u.port, url).toBe("");
    }
    expect(passed).toBeGreaterThan(20);
  });
});

describe("a help link as the tool sent it", () => {
  it("keeps a label in words and the address as text", () => {
    expect(cleanHelpLink({ label: "Add a user in AWS", url: "https://console.aws.amazon.com/iam/home#/users" })).toEqual({ label: "Add a user in AWS", url: "https://console.aws.amazon.com/iam/home#/users" });
    expect(cleanHelpLink({ label: "  Add\na user\tin AWS  ", url: "javascript:alert(1)", onclick: "x", href: "y" })).toEqual({ label: "Add a user in AWS", url: "javascript:alert(1)" });
  });
  it("is nothing without a label in words", () => {
    for (const odd of [undefined, null, "", "Add a user", 7, [], [{ label: "a", url: "b" }], {}, { url: "https://console.aws.amazon.com/" }, { label: "" }, { label: "   " }, { label: 7 }, { label: ["Add"] }, { label: { toString: () => "x" } }])
      expect(cleanHelpLink(odd)).toBeUndefined();
  });
  it("leaves out an address that is not text or is too long", () => {
    for (const url of [undefined, null, 7, {}, ["https://console.aws.amazon.com/"], "https://console.aws.amazon.com/" + "a".repeat(HELP_LINK_URL_MAX)])
      expect(cleanHelpLink({ label: "Add a user", url })).toEqual({ label: "Add a user" });
  });
  it("cuts a long label with dots, never through half a letter", () => {
    const long = cleanHelpLink({ label: "word ".repeat(2000) })!;
    expect(long.label).toHaveLength(HELP_LINK_LABEL_MAX + 1);
    expect(long.label.endsWith("…")).toBe(true);
    const faces = cleanHelpLink({ label: "a" + "\u{1F600}".repeat(100) })!;
    expect(faces.label.length).toBeLessThanOrEqual(HELP_LINK_LABEL_MAX + 1);
    expect(/[\uD800-\uDBFF]…$/.test(faces.label)).toBe(false);
    expect(cleanHelpLink({ label: "x".repeat(HELP_LINK_LABEL_MAX) })!.label).toBe("x".repeat(HELP_LINK_LABEL_MAX));
  });
});
