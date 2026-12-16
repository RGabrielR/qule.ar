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

test("un álbum privado también se cierra deslizando para arriba o para abajo; de costado sigue pasando de foto", async ({ page, browser, baseURL }) => {
  const owner = await createAccount(baseURL!, "Dueña Álbum");
  const viewer = await createAccount(baseURL!, "Mira Álbum");
  const headers = { Origin: baseURL! };
  const ownerPage = await browser.newPage({ baseURL });
  let ownerId: string;
  try {
    await signIn(ownerPage, owner);
    ownerId = (await (await ownerPage.request.get("/api/me")).json()).user.id;
    for (const r of [120, 200]) {
      const photo = await sharp({ create: { width: 600, height: 800, channels: 3, background: { r, g: 120, b: 140 } } }).png().toBuffer();
      await expect(await ownerPage.request.post("/api/me/photos", {
        headers, multipart: { file: { name: "foto.png", mimeType: "image/png", buffer: photo }, private: "1" },
      })).toBeOK();
    }
    await signIn(page, viewer);
    const viewerId = (await (await page.request.get("/api/me")).json()).user.id;
    await expect(await ownerPage.request.put(`/api/album/grants/${viewerId}`, { headers, data: { hours: 24 } })).toBeOK();
  } finally {
    await ownerPage.close();
  }

  await page.goto(`/perfil/${ownerId}`);
  const lightbox = page.getByRole("dialog");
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
    await page.getByRole("button", { name: "Foto 1" }).click();
    await expect(lightbox.getByRole("img", { name: "Foto 1 de 2" })).toBeVisible();
  };

  await open();
  await drag(-170, 5);
  await expect(lightbox).toContainText("2 de 2");
  await drag(0, 220);
  await expect(lightbox).toHaveCount(0);

  await open();
  await drag(0, -220);
  await expect(lightbox).toHaveCount(0);
});

test("una foto temporal también se cierra deslizando, además de tocando", async ({ page, browser, baseURL }) => {
  const me = await createAccount(baseURL!, "Mira Temporal");
  const other = await createAccount(baseURL!, "Manda Temporal");
  await signIn(page, me);
  const myId = (await (await page.request.get("/api/me")).json()).user.id as string;
  const otherPage = await browser.newPage({ baseURL });
  let chatId: string;
  try {
    await signIn(otherPage, other);
    const headers = { Origin: baseURL! };
    chatId = (await (await otherPage.request.post("/api/conversations", { headers, data: { userId: myId } })).json()).id;
    const photo = await sharp({ create: { width: 600, height: 800, channels: 3, background: { r: 160, g: 90, b: 120 } } }).png().toBuffer();
    await expect(await otherPage.request.post(`/api/conversations/${chatId}/messages`, {
      headers, multipart: { file: { name: "foto.png", mimeType: "image/png", buffer: photo }, expiring: "1" },
    })).toBeOK();
  } finally {
    await otherPage.close();
  }

  await page.goto(`/mensajes/${chatId}`);
  await page.getByRole("button", { name: /tocá para ver/ }).click();
  const temporal = page.getByRole("dialog", { name: "Foto temporal" });
  await expect(temporal).toBeVisible();
  await expect(temporal).toContainText("Tocá o deslizá para cerrar");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 180, y: 400 }] });
  for (let i = 1; i <= 10; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 180, y: 400 + i * 22 }] });
    await page.waitForTimeout(20);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(temporal).toHaveCount(0);
  await expect(page.getByText("Foto temporal · ya la viste")).toBeVisible();
});

test("volver con el gesto del celular cierra la foto y te deja en el chat", async ({ page, browser, baseURL }) => {
  const me = await createAccount(baseURL!, "Vuelve Foto");
  const other = await createAccount(baseURL!, "Manda Otra");
  await signIn(page, me);
  const myId = (await (await page.request.get("/api/me")).json()).user.id as string;
  const otherPage = await browser.newPage({ baseURL });
  let chatId: string;
  try {
    await signIn(otherPage, other);
    const headers = { Origin: baseURL! };
    chatId = (await (await otherPage.request.post("/api/conversations", { headers, data: { userId: myId } })).json()).id;
    const photo = await sharp({ create: { width: 600, height: 800, channels: 3, background: { r: 140, g: 90, b: 120 } } }).png().toBuffer();
    await expect(await otherPage.request.post(`/api/conversations/${chatId}/messages`, {
      headers, multipart: { file: { name: "foto.png", mimeType: "image/png", buffer: photo } },
    })).toBeOK();
  } finally {
    await otherPage.close();
  }

  await page.goto("/mensajes");
  await page.goto(`/mensajes/${chatId}`);
  const viewer = page.locator(".chat-photo-viewer[open]");
  const open = page.getByRole("button", { name: "Abrir foto" });

  // Volver cierra la foto y queda en el chat
  await open.click();
  await expect(viewer).toBeVisible();
  await page.goBack();
  await expect(viewer).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/mensajes/${chatId}$`));
  await expect(open).toBeVisible();

  // Cerrada con la cruz no deja pasos de más: volver sale del chat, como antes
  await open.click();
  await expect(viewer).toBeVisible();
  await page.getByRole("button", { name: "Cerrar foto" }).click();
  await expect(viewer).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/mensajes/${chatId}$`));
  await expect.poll(() => page.evaluate(() => history.state?.usr?.chatPhoto ?? null)).toBeNull();
  await page.goBack();
  await expect(page).toHaveURL(/\/mensajes$/);
});
