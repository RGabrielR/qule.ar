import { expect, request, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { createAccount, signIn } from "./fixtures";

test.use({ serviceWorkers: "block" });

type Account = Awaited<ReturnType<typeof createAccount>>;

async function publish(baseURL: string, page: Page, account: Account, colors: string[]) {
  await signIn(page, account);
  const api = await request.newContext({ baseURL, storageState: await page.context().storageState(), extraHTTPHeaders: { Origin: baseURL } });
  try {
    for (const color of colors) {
      const buffer = await sharp({ create: { width: 360, height: 640, channels: 3, background: color } }).png().toBuffer();
      const res = await api.post("/api/stories", { multipart: { file: { name: "historia.png", mimeType: "image/png", buffer } } });
      expect(res.ok(), await res.text()).toBe(true);
    }
  } finally {
    await api.dispose();
  }
}

async function openStoryOf(page: Page, name: string) {
  await page.goto("/historias");
  await expect(page.getByRole("region", { name: "Historias", exact: true })).toBeVisible();
  await page.locator(".story-pager .stories-appbar").getByRole("button", { name: "Personas", exact: true }).click();
  await page.locator(".story-person").filter({ hasText: name }).click();
  await expect(page.locator(".story-pager__name")).toHaveText(name);
}

test("reaccionar a una historia: la ve quien la publicó y tocar la misma la saca", async ({ page, browser, baseURL }) => {
  const author = await createAccount(baseURL!, "Autora Reacciones");
  const authorContext = await browser.newContext({ baseURL: baseURL!, serviceWorkers: "block" });
  const authorPage = await authorContext.newPage();
  await publish(baseURL!, authorPage, author, ["#4f7cac"]);

  const fan = await createAccount(baseURL!, "Quien Reacciona");
  await signIn(page, fan);
  await openStoryOf(page, author.name);
  const foot = page.locator(".story-pager__foot");
  await foot.getByRole("button", { name: "Reaccionar a esta historia" }).click();
  const sheet = page.getByRole("dialog", { name: "Reaccionar" });
  await expect(sheet).toBeVisible();
  await expect(page.locator(".story-pager__bar-fill")).toHaveCSS("animation-play-state", "paused");
  await sheet.getByRole("button", { name: "Fuego" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(foot.getByRole("button", { name: /^Tu reacción: Fuego/ })).toBeVisible();
  // Al cerrar la hoja, el foco vuelve al visor y la historia sigue
  await expect(page.locator(".story-pager__bar-fill")).toHaveCSS("animation-play-state", "running");

  await authorPage.goto("/historias");
  await openStoryOf(authorPage, "Tu historia");
  await expect(authorPage.getByRole("button", { name: "Responder en privado" })).toHaveCount(0);
  await authorPage.getByRole("button", { name: "1 reacción", exact: true }).click();
  await expect(authorPage.getByRole("dialog", { name: "Reacciones" }).locator(".story-person")).toContainText([fan.name]);

  await foot.getByRole("button", { name: /^Tu reacción/ }).click();
  await page.getByRole("dialog", { name: "Reaccionar" }).getByRole("button", { name: "Fuego" }).click();
  await expect(foot.getByRole("button", { name: "Reaccionar a esta historia" })).toBeVisible();
  await authorContext.close();
});

test("responder una historia: si falla no se pierde el texto, y abre el chat con la historia citada", async ({ page, browser, baseURL }) => {
  const author = await createAccount(baseURL!, "Autora Respuestas");
  const authorContext = await browser.newContext({ baseURL: baseURL!, serviceWorkers: "block" });
  const authorPage = await authorContext.newPage();
  await publish(baseURL!, authorPage, author, ["#7c4fac"]);

  await signIn(page, await createAccount(baseURL!, "Quien Responde"));
  await openStoryOf(page, author.name);
  await page.getByRole("button", { name: "Responder en privado" }).click();
  const sheet = page.getByRole("dialog", { name: `Responder a ${author.name}` });
  await expect(sheet.getByLabel("Tu mensaje")).toBeFocused();
  await expect(sheet.getByRole("button", { name: "Enviar" })).toBeDisabled();
  await sheet.getByLabel("Tu mensaje").fill("Qué buena foto");
  await page.route("**/api/conversations/*/messages", (route) => route.fulfill({ status: 503, json: { error: "Probá de nuevo en un rato." } }), { times: 1 });
  await sheet.getByRole("button", { name: "Enviar" }).click();
  await expect(sheet.getByRole("alert")).toBeVisible();
  await expect(sheet.getByLabel("Tu mensaje")).toHaveValue("Qué buena foto");
  await sheet.getByRole("button", { name: "Enviar" }).click();

  await expect(page).toHaveURL(/\/mensajes\/[^/]+$/);
  const bubble = page.locator(".bubble").filter({ hasText: "Qué buena foto" });
  await expect(bubble).toHaveCount(1);
  await expect(bubble).toContainText("Respondiste a su historia");
  await expect.poll(() => bubble.locator(".story-quote img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

  await authorPage.goto(new URL(page.url()).pathname);
  const received = authorPage.locator(".bubble").filter({ hasText: "Qué buena foto" });
  await expect(received).toContainText("Respondió a tu historia");
  const { people } = await authorPage.evaluate(() => fetch("/api/stories").then((r) => r.json())) as { people: { mine?: boolean; stories: { id: string }[] }[] };
  const own = people.find((p) => p.mine)!.stories[0].id;
  await authorPage.evaluate((id) => fetch(`/api/stories/${id}`, { method: "DELETE" }), own);
  await authorPage.reload();
  await expect(received).toContainText("Esa historia ya no está");
  await authorContext.close();
});

test("el visor solo pide las fotos cercanas y el pie entra a 375 px en los dos temas", async ({ page, baseURL }) => {
  const now = Date.now();
  const people = Array.from({ length: 6 }, (_, p) => ({
    id: `persona-${p}`, name: `Persona ${p}`, age: 30, photo: null,
    stories: Array.from({ length: 5 }, (_, s) => ({
      id: `h${p}-${s}`, url: `/api/stories/h${p}-${s}/photo`, thumb: `/api/stories/h${p}-${s}/photo?s=thumb`, ai: null,
      createdAt: new Date(now - 60_000).toISOString(), expiresAt: new Date(now + 3_600_000).toISOString(),
    })),
  }));
  const photo = await sharp({ create: { width: 360, height: 640, channels: 3, background: "#4f7cac" } }).webp().toBuffer();
  const asked = new Set<string>();
  await signIn(page, await createAccount(baseURL!, "Quien Mira Pocas"));
  await page.route("**/api/stories", (route) => route.fulfill({ json: { people, nextCursor: null } }));
  await page.route("**/api/stories/*/photo*", (route) => {
    asked.add(new URL(route.request().url()).pathname.split("/")[3]);
    return route.fulfill({ contentType: "image/webp", body: photo });
  });
  await page.goto("/historias");
  await expect(page.locator(".story-pager__bar-fill")).toBeVisible();
  await page.waitForTimeout(500);
  expect([...asked].sort()).toEqual(["h0-0", "h0-1", "h1-0"]);
  await page.locator(".story-pager").press("ArrowRight");
  await expect.poll(() => asked.has("h0-2")).toBe(true);

  for (const theme of ["oscuro", "penumbra"]) {
    await page.evaluate((name) => {
      if (name === "oscuro") delete document.documentElement.dataset.theme;
      else document.documentElement.dataset.theme = name;
    }, theme);
    for (const name of ["Responder en privado", "Reaccionar a esta historia"]) {
      const box = (await page.getByRole("button", { name }).boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(375);
      expect(box.y + box.height).toBeLessThanOrEqual(812);
    }
  }
});
