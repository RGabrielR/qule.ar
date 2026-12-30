import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { createAccount, signIn, uniqueName } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 }, serviceWorkers: "block" });

test("al pasar las fotos del grupo, las que siguen se piden antes de llegar, y no todas juntas", async ({ page, baseURL }) => {
  const owner = await createAccount(baseURL!, "Ana Desliza");
  await signIn(page, owner);
  const created = await page.request.post("/api/groups", { data: { name: uniqueName("Fotos de corrido") }, headers: { Origin: baseURL! } });
  await expect(created).toBeOK();
  const { id } = await created.json();

  // Las fotos dependen de una lista de grupos del servidor: acá se arman con respuestas de mentira
  const photos = Array.from({ length: 24 }, (_, i) => ({
    id: `foto-${i}`, groupId: id, body: "", status: "published", scheduledAt: new Date(Date.now() - i * 60_000).toISOString(),
    photo: "available", author: { id: "beto", name: "Beto", photo: null, explicit: false }, replyTo: null, reactions: [],
  }));
  const image = await sharp({ create: { width: 90, height: 120, channels: 3, background: { r: 90, g: 140, b: 120 } } }).webp().toBuffer();
  const asked: string[] = [];
  const held: (() => void)[] = [];
  let hold = true;
  await page.route((url) => url.pathname === `/api/groups/${id}`, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    const info = body.group ?? body;
    info.photoPilot = true;
    await route.fulfill({ response, json: body });
  });
  await page.route((url) => url.pathname === `/api/groups/${id}/photos`, (route) => route.fulfill({ json: { photos, hasOlder: false, hasNewer: false } }));
  await page.route((url) => url.pathname.startsWith(`/api/groups/${id}/messages/foto-`), async (route) => {
    asked.push(route.request().url().match(/foto-\d+/)![0]);
    if (hold) await new Promise<void>((resolve) => held.push(resolve));
    await route.fulfill({ body: image, contentType: "image/webp", headers: { "Cache-Control": "private, no-store" } });
  });

  await page.goto(`/grupos/${id}`);
  await page.getByRole("button", { name: "Opciones del grupo" }).click();
  await page.getByText("Ver fotos del grupo").click();
  const list = page.locator(".photo-feed[open] .photo-feed__list");
  await expect(list).toBeVisible();

  // Primero, la que se está mirando y la que sigue: con mala conexión, las otras no les sacan lugar
  await expect.poll(() => [...asked].sort()).toEqual(["foto-0", "foto-1"]);
  await page.waitForTimeout(300);
  expect(asked).toHaveLength(2);
  // Cuando llegan, las cuatro que siguen, y nada más
  hold = false;
  held.forEach((release) => release());
  await expect.poll(() => [...asked].sort()).toEqual(["foto-0", "foto-1", "foto-2", "foto-3", "foto-4"]);
  await page.waitForTimeout(300);
  expect(asked).toHaveLength(5);

  const loaded = (i: number) => list.locator(".photo-feed__item").nth(i).evaluate((el) => {
    const img = el.querySelector<HTMLImageElement>("img[src*='/photo']");
    return Boolean(img?.complete && img.naturalWidth);
  });
  const goTo = (i: number) => list.evaluate((el, n) => { el.scrollTop = el.querySelector(".photo-feed__item")!.getBoundingClientRect().height * n; }, i);
  for (let i = 1; i <= 5; i++) {
    // Al llegar ya está cargada
    await expect.poll(() => loaded(i)).toBe(true);
    await goTo(i);
    await expect.poll(() => asked.includes(`foto-${i + 4}`)).toBe(true);
  }
  // Para arriba también: se adelantan las de ese lado
  await goTo(20);
  await expect.poll(() => asked.includes("foto-20")).toBe(true);
  expect(asked).not.toContain("foto-15");
  await goTo(19);
  await expect.poll(() => asked.includes("foto-15")).toBe(true);
  // Ninguna se pide dos veces
  expect(new Set(asked).size).toBe(asked.length);
});
