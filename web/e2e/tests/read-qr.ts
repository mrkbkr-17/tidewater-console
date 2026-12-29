import type { APIRequestContext, Locator } from "@playwright/test";

const STAND_IN = process.env.E2E_SIGNIN || "";

/** What a phone would read off the screen: a screenshot of the picture as the browser drew it, given to a real decoder (signin_consoles.py). */
export async function readQr(picture: Locator, request: APIRequestContext): Promise<string[]> {
  const png = (await picture.screenshot()).toString("base64");
  const blank = await picture.page().context().newPage();
  const { width, grey } = await blank.evaluate(async (data) => {
    const img = new Image();
    img.src = "data:image/png;base64," + data;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width; c.height = img.height;
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0);
    const p = g.getImageData(0, 0, c.width, c.height).data;
    return { width: c.width, grey: Array.from({ length: c.width * c.height }, (_, n) => Math.round((p[4 * n] + p[4 * n + 1] + p[4 * n + 2]) / 3)) };
  }, png);
  await blank.close();
  const r = await request.post(STAND_IN + "/control/read-qr?width=" + width, { data: Buffer.from(grey), headers: { "content-type": "application/octet-stream" } });
  return ((await r.json()) as { texts: string[] }).texts;
}
