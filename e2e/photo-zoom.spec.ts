import { expect, request, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { createAccount, signIn, uniqueName } from "./fixtures";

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

/** Gestos con los dedos en el medio de `selector`, y cuánto está ampliada la foto. */
async function fingers(page: Page, selector: string) {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: string, points: [number, number][]) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const tap = async () => { await touch("touchStart", [[180, 380]]); await touch("touchEnd", []); };
  const drag = async (dy: number) => {
    await touch("touchStart", [[180, 380]]);
    for (let i = 1; i <= 10; i++) await touch("touchMove", [[180, 380 + (i * dy) / 10]]);
    await touch("touchEnd", []);
  };
  const pinch = async () => {
    await touch("touchStart", [[140, 380], [220, 380]]);
    for (let i = 1; i <= 10; i++) await touch("touchMove", [[140 - i * 8, 380], [220 + i * 8, 380]]);
    await touch("touchEnd", []);
  };
  const scale = () => page.locator(selector).evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a);
  return { tap, drag, pinch, scale };
}

for (const theme of ["oscuro", "penumbra"]) {
  test(`la foto de perfil se abre entera y se amplía; las tapadas no se abren (${theme})`, async ({ page, baseURL }, info) => {
    const author = await createAccount(baseURL!, "Perfil Entero");
    const viewer = await createAccount(baseURL!, "Mira Entero");
    const api = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
    let id: string;
    try {
      await expect(await api.post("/api/auth/sign-in/email", { data: { email: author.email, password: author.password } })).toBeOK();
      id = (await (await api.get("/api/me")).json()).user.id;
      for (const background of ["teal", "purple", "navy"]) {
        const buffer = await sharp({ create: { width: 800, height: 1000, channels: 3, background } }).png().toBuffer();
        await expect(await api.post("/api/me/photos", { multipart: { file: { name: "foto.png", mimeType: "image/png", buffer } } })).toBeOK();
      }
    } finally {
      await api.dispose();
    }
    await page.addInitScript((t) => {
      localStorage.setItem("mortero:tema", t);
      localStorage.setItem("mortero:avisos-oculto", String(Date.now()));
    }, theme);
    // La segunda va tapada
    await page.route(`**/api/users/${id}`, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), photosBlur: [false, true, false] } });
    });
    await signIn(page, viewer);
    await page.goto(`/perfil/${id}`);
    const cover = page.locator(".profile__photo");
    const open = cover.getByRole("button", { name: "Ver la foto entera" });

    await open.click();
    const viewerDialog = page.getByRole("dialog", { name: "Fotos de perfil" });
    await expect(viewerDialog.getByText("1 de 2")).toBeVisible();
    await expect(viewerDialog.locator("img")).toHaveCount(2);
    const { tap, pinch, scale } = await fingers(page, '.lightbox__slide[aria-hidden="false"] .zoomable');
    await tap(); await tap();
    await expect.poll(scale).toBeGreaterThan(2);
    await page.waitForTimeout(400);
    await page.screenshot({ path: info.outputPath(`perfil-ampliada-${theme}.png`) });
    await page.waitForTimeout(400);
    await tap(); await tap();
    await expect.poll(scale).toBe(1);
    await pinch();
    await expect.poll(scale).toBeGreaterThan(1.5);
    await viewerDialog.getByRole("button", { name: "Cerrar" }).click();
    await expect(viewerDialog).toHaveCount(0);

    // A los costados se sigue pasando de foto, y la tapada no se abre
    await cover.getByRole("button", { name: "Foto siguiente" }).click();
    await expect(cover.getByRole("button", { name: "Ver foto", exact: true })).toBeVisible();
    await expect(open).toHaveCount(0);
    await cover.getByRole("button", { name: "Foto siguiente" }).click();
    await open.click();
    await expect(viewerDialog.getByText("2 de 2")).toBeVisible();
  });
}

test("las fotos del grupo se amplían sin perder el deslizar de una a otra", async ({ page, baseURL }, info) => {
  const owner = await createAccount(baseURL!, "Ana Amplía");
  await page.addInitScript(() => localStorage.setItem("mortero:avisos-oculto", String(Date.now())));
  await signIn(page, owner);
  const { id } = await (await page.request.post("/api/groups", { data: { name: uniqueName("Fotos ampliadas") }, headers: { Origin: baseURL! } })).json();
  const photos = Array.from({ length: 4 }, (_, i) => ({
    id: `foto-${i}`, groupId: id, body: "", status: "published", scheduledAt: new Date(Date.now() - i * 60_000).toISOString(),
    photo: "available", author: { id: "beto", name: "Beto", photo: null, explicit: false }, replyTo: null, reactions: [],
  }));
  const image = await sharp({ create: { width: 600, height: 800, channels: 3, background: { r: 90, g: 140, b: 120 } } }).webp().toBuffer();
  await page.route((url) => url.pathname === `/api/groups/${id}`, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    (body.group ?? body).photoPilot = true;
    await route.fulfill({ response, json: body });
  });
  await page.route((url) => url.pathname === `/api/groups/${id}/photos`, (route) => route.fulfill({ json: { photos, hasOlder: false, hasNewer: false } }));
  await page.route((url) => url.pathname.startsWith(`/api/groups/${id}/messages/foto-`), (route) => route.fulfill({ body: image, contentType: "image/webp" }));
  await page.goto(`/grupos/${id}`);
  await page.getByRole("button", { name: "Opciones del grupo" }).click();
  await page.getByText("Ver fotos del grupo").click();
  const list = page.locator(".photo-feed[open] .photo-feed__list");
  await expect(list.locator('[data-current="true"] .zoomable')).toBeVisible();
  const { tap, drag, pinch, scale } = await fingers(page, '.photo-feed__item[data-current="true"] .zoomable');
  const top = () => list.evaluate((el) => el.scrollTop);

  await pinch();
  await expect.poll(scale).toBeGreaterThan(1.5);
  await page.screenshot({ path: info.outputPath("grupo-ampliada.png") });
  // Ampliada, el dedo mueve la foto y la lista se queda quieta
  await drag(-250);
  await page.waitForTimeout(400);
  expect(await top()).toBe(0);
  await tap(); await tap();
  await expect.poll(scale).toBe(1);
  // En su tamaño, deslizar pasa a la siguiente
  await page.waitForTimeout(400);
  await drag(-300);
  await expect.poll(top).toBeGreaterThan(400);
  await expect(list.locator(".photo-feed__item").nth(1)).toHaveAttribute("data-current", "true");
  expect(await scale()).toBe(1);
});
