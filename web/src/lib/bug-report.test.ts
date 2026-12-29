import { describe, expect, it } from "vitest";
import { browserName, emailLink, errorType, issueLink, MAX, withoutPrivate, writeReport } from "./bug-report";

const WHERE = { page: ["Amazon S3", "Buckets"], versions: ["Tidewater console 0.4.0", "Tidewater for Amazon S3 0.8.0"] };
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const body = (link: string) => new URL(link).searchParams.get("body");

describe("the report", () => {
  it("holds what was typed and where, and its first sentence is the title", () => {
    const r = writeReport({ what: "The list stays empty. I pressed Refresh.", want: "My buckets" }, WHERE, CHROME);
    expect(r).toEqual({ title: "The list stays empty", took: [], report: "What went wrong\nThe list stays empty. I pressed Refresh.\n\nWhat I expected\nMy buckets\n\n"
      + "Details from Tidewater\nPage: Amazon S3, Buckets\nTidewater console 0.4.0\nTidewater for Amazon S3 0.8.0\nBrowser: Chrome 143 on Windows" });
  });

  it("takes account numbers, email and IP addresses and AWS resource names out of what was typed", () => {
    const took = new Set<string>();
    expect(withoutPrivate("In 1111 2222 3333 and 111122223333, ann@example.com at 192.0.2.7 saw arn:aws:s3:::photos, not 0.8.0", took))
      .toBe("In [account number] and [account number], [email] at [IP address] saw [AWS name] not 0.8.0");
    expect(took.size).toBe(4);
  });

  it("after a failed page names the error's type, never its message", () => {
    const type = errorType(new TypeError("cannot read 'payroll-bucket'"));
    const { report } = writeReport({ what: "x", want: "" }, { ...WHERE, failed: { said: "This page didn’t open", type } }, CHROME);
    expect(report).toContain("Error: This page didn’t open (TypeError in Buckets)");
    expect(report).not.toContain("payroll");
    const odd = new Error(); odd.name = "bucket payroll";
    expect([errorType(odd), errorType("payroll")]).toEqual(["Error", "Error"]);
  });

  it("fits in its box when everything is as long as it may be", () => {
    const long = "w".repeat(500), where = { page: [long, long], versions: [long, long], failed: { said: long, type: "TypeError" } };
    expect(writeReport({ what: "a".repeat(MAX.what), want: "b".repeat(MAX.want) }, where, CHROME).report.length).toBeLessThanOrEqual(MAX.report + 200);
  });
});

it("the browser is told apart, though most call themselves Chrome or Safari", () => {
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ";
  expect([CHROME + " Edg/143.0", "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0", mac + "AppleWebKit/605 Version/19.1 Safari/605", "?"].map(browserName))
    .toEqual(["Edge 143 on Windows", "Firefox 140 on Linux", "Safari 19 on macOS", "another browser"]);
});

describe("the links", () => {
  it("fill in the email and GitHub's form", () => {
    expect(emailLink("A & B", "one\ntwo")).toBe("mailto:bugs@tidewater.tools?subject=A%20%26%20B&body=one%0D%0Atwo");
    expect(body(issueLink("A", "one\ntwo & more"))).toBe("one\ntwo & more");
  });
  it("leave a report out that is too long for them, name a report without a title, and take half a sign", () => {
    expect(emailLink(" ", "é".repeat(400))).toBe("mailto:bugs@tidewater.tools?subject=A%20bug%20in%20Tidewater");
    expect(body(issueLink("A", "漢".repeat(1500)))).toBeNull();
    expect(emailLink("a\ud83d", "b")).toContain("subject=a&");
  });
});

// Every secret here is made up, and put together from parts, so that no search for secrets stops at this file.
const SECRET = "Zz9" + "k".repeat(34) + "41x", ACCESS = "AKIA" + "Q3EXAMPLE7EXAMPL", SETUP_CODE = "K7QM-" + "4TXD", SIGN_IN = "v1." + "QUJD".repeat(30);
const PEM = (kind: string) => "-----BEGIN " + kind + "PRIVATE " + "KEY-----\n" + SECRET;
const SIGNED = "https://photos.s3.amazonaws.com/a.jpg?X-Amz-Credential=x%2F2026&X-Amz-Signature=";

describe("secrets in what was typed", () => {
  it.each([
    ["AWS key", ACCESS, ACCESS], ["AWS key", "It is " + SECRET + ".", SECRET], ["AWS key", "aws_secret_access_key = " + SECRET, SECRET],
    ["AWS key", "Secret access key\n" + SECRET, SECRET], ["AWS key", "aws_session_token=" + "IQoJ" + "b3Jp".repeat(60) + "==", "b3Jp"],
    ["password or token", PEM("RSA ") + "\n-----END RSA PRIVATE " + "KEY-----", SECRET], ["password or token", PEM(""), SECRET],
    ["password or token", "password: Summer2026!", "Summer"], ["password or token", "My password is Summer2026.", "Summer"], ["password or token", "The password 'pa$sword' fails", "pa$s"],
    ["password or token", "DB_PASSWORD=hunter", "hunter"], ["password or token", "DB_PASS=hunter", "hunter"], ["password or token", "password = 'two words'", "words"],
    ["password or token", '{"clientSecret": "only letters"}', "letters"], ["password or token", "mysql --password hunter22", "hunter"], ["password or token", "pin password: 48151623", "4815"],
    ["password or token", "IDENTIFIED BY 'hunter'", "hunter"], ["password or token", "postgres://ann:hunter@db/x", "hunter"], ["password or token", "<Password>hunter</Password>", "hunter"],
    ["password or token", "Authorization: Basic aHVudGVy", "aHVu"], ["password or token", "Bearer abcdef123456", "abcdef"], ["password or token", "it sent eyJhbGciOiJI.eyJzdWIi.c2ln", "eyJ"],
    ["password or token", "X-Tidewater-Aws-Sign-In: " + SIGN_IN, "QUJD"], ["password or token", "https://hooks.slack.com/" + "services/T00/B00/x1", "B00"],
    ["setup code", "Type this setup code: " + SETUP_CODE, SETUP_CODE], ["setup code", "The setup code is now " + SETUP_CODE + ".", SETUP_CODE], ["setup code", "code " + SETUP_CODE, SETUP_CODE],
    ["setup code", "setup code: " + SETUP_CODE.replace("-", "").toLowerCase(), "k7qm"], ["setup code", "http://localhost:8080/start#" + SETUP_CODE, SETUP_CODE],
    ["setup code", "setup code: KQQM-RTXD", "KQQM"],
    ["signed link", SIGNED + "ab12", "photos"], ["signed link", "https://d1.cloudfront.net/a?Expires=1&Signature=ab~&Key-Pair-Id=K", "cloudfront"], ["signed link", "&X-Amz-Signature=ab12", "ab12"],
  ])("takes out a %s: %s", (kind, text, secret) => {
    const took = new Set<string>(), left = withoutPrivate("Before " + text + "\nafter", took);
    expect([...took]).toEqual([kind]);
    expect(left).toMatch(/^Before /);
    expect(left).toContain("[" + kind + "]");
    expect(left).not.toContain(secret);
    expect(withoutPrivate(left)).toBe(left);   // a report is looked through again when it leaves
  });

  // 40 things people write about these very words, each with 5 endings: 200 reports.
  const SAID = ["Password: it never works", "The password is wrong every time", "My password was refused: wrong password", "Token: the list is empty", "The token is missing", "The token is expired, it said",
    "Access key: I can’t find the page", "The access key is in us-east-1", "The access keys page shows 12 keys", "Secret: eu-west-1 has none", "Secrets Manager says 3 secrets", "Credentials: S3 and EC2 both fail",
    "The credentials were not found", "Password must have 8 characters", "The password is 12characters long", "The token is valid for 90 days", "The token was made at 10:30am", "Token: 10:30am was the last one", "The token is OAuth2",
    "The password is SHA256 hashed", "The password 'wrong' message stays", 'It said about my token: "Token has expired"', "The setup code is not accepted", "Setup code: it is on the terminal", "The setup code page is READ-ONLY",
    "Status code 200, FULL-TEXT search", "Error code: AccessDenied", "The setup code box says HELP-DESK", "See https://docs.aws.amazon.com/s3/index.html?page=2", "The link http://localhost:8080/start does nothing", "The signature is missing",
    "A signed link opens an empty page", "The private key file is missing", "The bearer of bad news", "Authorization: it failed twice", "See <Token> in the guide", "Version v1.27.4 of the app", "Commit " + "0a1b2c3d".repeat(5) + " broke it",
    "The secret is safe, the page isn’t", "The user code field jumps on an iPhone 15"];
  const ENDS = [".", " since 0.8.0.", ", and Refresh doesn’t help!", "\nI pressed it 3 times on 28/12/2026.", " (Chrome 143, Windows 11); a t3.medium shows it too?"];
  it("leaves the ordinary words of 200 reports alone", () => {
    const reports = SAID.flatMap((said) => ENDS.map((end) => said + end));
    expect(reports).toHaveLength(200);
    expect(reports.filter((r) => withoutPrivate(r) !== r)).toEqual([]);
  });

  it("takes no longer than the text is long", () => {
    const pieces = [PEM(""), "password", "password: ", "password: a", "DB_PASS=", "secret ", "token:", "--", "--a", '"token":"', "<Token>", "v1.", "v1.aaaaaaaaaaaaaaaaaaaa", "setup code", "setup code: ", "/start#", "code ", "K7QM-", "://a:", "https://",
      "https://a?", "eyJ", "Bearer ", "x-amz-signature=", "IQoJ", "arn:aws:", "a@", "a.", "a", "A", "1", "aA1", " ", "'", '"', "\\", "=", "-", "\n"];
    const slow = pieces.filter((piece) => { const at = performance.now(); withoutPrivate(piece.repeat(300_000 / piece.length)); return performance.now() - at > 3000; });
    expect(slow).toEqual([]);
  }, 60_000);
});
