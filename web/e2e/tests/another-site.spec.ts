// A page on another site (here: another port of the same machine, so the browser does send the sign-in cookie) posts a
// form at the console: nothing changes, and the person lands on a plain page.
import { expect, test } from "@playwright/test";

for (const [name, path, field] of [["sign out", "/signin/sign-out", ""], ["look for updates", "/api/v1/updates/check", "tool"]]) {
  test(`a form on another site cannot ${name}`, async ({ page, baseURL }) => {
    await page.goto("/app/");
    await expect(page.getByText("Signed in as", { exact: true })).toBeVisible();
    await page.route("http://127.0.0.1:9/", (r) => r.fulfill({ contentType: "text/html",
      body: `<form method="post" action="${baseURL}${path}"><input name="${field || "x"}" value="lamps"><button>Win a prize</button></form>` }));
    await page.goto("http://127.0.0.1:9/");
    await page.getByRole("button", { name: "Win a prize" }).click();
    await expect(page.getByRole("heading", { name: "Nothing was changed" })).toBeVisible();
    await expect(page.getByText(/came from another site/)).toBeVisible();
    expect((await page.request.get("/api/v1/me")).status()).toBe(200);
    const tools = (await (await page.request.get("/api/v1/plugins")).json()).plugins as { id: string }[];
    expect(tools.map((t) => t.id)).toContain("lamps");
    await page.getByRole("link", { name: "Go to the console" }).click();
    await expect(page.getByText("Signed in as", { exact: true })).toBeVisible();
  });
}
