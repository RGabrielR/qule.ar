import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { createAccount, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

test("una foto del chat se cierra deslizándola para abajo o para arriba; poquito o de costado, no", async ({ page, browser, baseURL }) => {
  const me = await createAccount(baseURL!, "Mira Foto");
  const other = await createAccount(baseURL!, "Manda Foto");
  await signIn(page, me);
  const myId = (await (await page.request.get("/api/me")).json()).user.id as string;
  const otherPage = await browser.newPage({ baseURL });
  let chatId: string;
  try {
    await signIn(otherPage, other);
    const headers = { Origin: baseURL! };
    const chat = await otherPage.request.post("/api/conversations", { headers, data: { userId: myId } });
    chatId = (await chat.json()).id;
    const photo = await sharp({ create: { width: 600, height: 800, channels: 3, background: { r: 90, g: 140, b: 120 } } }).png().toBuffer();
    await expect(await otherPage.request.post(`/api/conversations/${chatId}/messages`, {
      headers, multipart: { file: { name: "foto.png", mimeType: "image/png", buffer: photo } },
    })).toBeOK();
  } finally {
    await otherPage.close();
  }

  await page.goto(`/mensajes/${chatId}`);
  const viewer = page.locator(".chat-photo-viewer[open]");
  const cdp = await page.context().newCDPSession(page);
  const drag = async (dx: number, dy: number) => {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 180, y: 400 }] });
    for (let i = 1; i <= 10; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 180 + (dx * i) / 10, y: 400 + (dy * i) / 10 }] });
      await page.waitForTimeout(20);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  const open = async () => {
    await page.getByRole("button", { name: "Abrir foto" }).click();
    await expect(viewer).toBeVisible();
  };

  await open();
  await drag(0, 50);
  await drag(150, 10);
  await expect(viewer).toBeVisible();

  await drag(0, 220);
  await expect(viewer).toHaveCount(0);

  await open();
  await drag(0, -220);
  await expect(viewer).toHaveCount(0);
});
