import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { createAccount, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

test("una foto del chat se amplía con doble toque o pellizcando; ampliada, deslizar la mueve y no la cierra", async ({ page, browser, baseURL }) => {
  const me = await createAccount(baseURL!, "Amplía Foto");
  const other = await createAccount(baseURL!, "Manda Zoom");
  await signIn(page, me);
  const myId = (await (await page.request.get("/api/me")).json()).user.id as string;
  const otherPage = await browser.newPage({ baseURL });
  let chatId: string;
  try {
    await signIn(otherPage, other);
    const headers = { Origin: baseURL! };
    chatId = (await (await otherPage.request.post("/api/conversations", { headers, data: { userId: myId } })).json()).id;
    const photo = await sharp({ create: { width: 600, height: 800, channels: 3, background: { r: 90, g: 140, b: 120 } } }).png().toBuffer();
    await expect(await otherPage.request.post(`/api/conversations/${chatId}/messages`, {
      headers, multipart: { file: { name: "foto.png", mimeType: "image/png", buffer: photo } },
    })).toBeOK();
  } finally {
    await otherPage.close();
  }

  await page.goto(`/mensajes/${chatId}`);
  await page.getByRole("button", { name: "Abrir foto" }).click();
  const viewer = page.locator(".chat-photo-viewer[open]");
  await expect(viewer).toBeVisible();
  const photo = viewer.locator(".zoomable");
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: string, points: [number, number][]) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const tap = async () => { await touch("touchStart", [[180, 420]]); await touch("touchEnd", []); };
  const scale = () => photo.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a);

  // Doble toque: amplía; otro doble toque: vuelve
  await tap(); await tap();
  await expect.poll(scale).toBeGreaterThan(2);
  // Ampliada, arrastrar para abajo la mueve: el visor sigue abierto
  await touch("touchStart", [[180, 400]]);
  for (let i = 1; i <= 10; i++) await touch("touchMove", [[180, 400 + i * 22]]);
  await touch("touchEnd", []);
  await expect(viewer).toBeVisible();
  await page.waitForTimeout(400);
  await tap(); await tap();
  await expect.poll(scale).toBe(1);

  // Pellizcar amplía siguiendo los dedos
  await touch("touchStart", [[140, 420], [220, 420]]);
  for (let i = 1; i <= 10; i++) await touch("touchMove", [[140 - i * 8, 420], [220 + i * 8, 420]]);
  await touch("touchEnd", []);
  await expect.poll(scale).toBeGreaterThan(1.5);
});
