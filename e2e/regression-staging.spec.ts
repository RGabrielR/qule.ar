import { expect, test, type Page } from "@playwright/test";
import { createAccount, logIn, uniqueName } from "./fixtures";

// Errores que aparecieron al probar staging el 23/12/2026
test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });

const people = Array.from({ length: 60 }, (_, i) => ({
  id: `demo-${i}`, name: `Perfil ${i + 1}`, age: 30, photo: null, online: false, recent: false, favorite: false, distance: null,
}));

const hideNotifyBanner = (page: Page) => page.addInitScript(() => localStorage.setItem("mortero:avisos-oculto", String(Date.now())));

test("sin ubicación compartida, Gente vuelve de un perfil con los avisos y la grilla donde estaban", async ({ page, baseURL }) => {
  await page.clock.setFixedTime(new Date("2026-12-24T15:00:00Z"));
  await hideNotifyBanner(page);
  await page.route("**/api/config", async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), nochebuenaGroup: "grupo-de-nochebuena" } });
  });
  await page.route(/\/api\/nearby\?/, (route) => route.fulfill({ json: { hasLocation: false, people, nextOffset: null } }));
  await logIn(page, await createAccount(baseURL!, "Andrea Sin Zona"));

  const grid = page.locator(".nearby-page");
  const target = page.getByRole("link", { name: "Perfil 25", exact: true });
  await expect(page.locator(".locate-bar")).toBeVisible();
  await expect(page.getByRole("region", { name: /^Nadie brinda solo/ })).toBeVisible();
  await expect(target).toBeAttached();
  // Con las letras ya cargadas: si no, los avisos cambian de alto mientras se mide
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await grid.evaluate((el) => { el.scrollTop = 900; });
  const top = () => target.evaluate((el) => Math.round(el.getBoundingClientRect().top));
  const before = await top();

  await target.tap();
  await expect(grid).toHaveCount(0);
  await page.goBack();
  await expect(grid).toBeVisible();
  await expect(page.locator(".locate-bar")).toBeAttached();
  await page.waitForTimeout(300);
  expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
});

test("el cartel de avisos no tapa Borrar grupo", async ({ page, baseURL }) => {
  await logIn(page, await createAccount(baseURL!, "Gala Borra"));
  const created = await page.request.post("/api/groups", { headers: { Origin: baseURL! }, data: { name: uniqueName("Para borrar") } });
  const { id } = await created.json();
  await page.goto(`/grupos/${id}/editar`);
  const banner = page.getByRole("region", { name: "Activar avisos" });
  await expect(banner).toBeVisible();
  const remove = page.getByRole("button", { name: "Borrar grupo", exact: true });
  await expect(remove).toBeAttached();
  // Con la página bajada hasta el final, el botón queda arriba del cartel
  await expect.poll(async () => {
    await page.locator(".page").last().evaluate((el) => { el.scrollTop = el.scrollHeight; });
    const [button, card] = [await remove.boundingBox(), await banner.boundingBox()];
    return card!.y - (button!.y + button!.height);
  }).toBeGreaterThanOrEqual(0);
  await remove.tap();
  await expect(page.getByText("No se puede deshacer.")).toBeVisible();
});

test("si la respuesta de Quién me vio llega cortada, la pantalla no se rompe", async ({ page, baseURL }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await hideNotifyBanner(page);
  await logIn(page, await createAccount(baseURL!, "Vero Visitas"));
  await page.route("**/api/me/views", (route) => route.fulfill({ contentType: "application/json", body: '[{"id":"demo-1","na' }));
  await page.goto("/visitas");
  await expect(page.getByRole("heading", { name: "Quién me vio" })).toBeVisible();
  await expect(page.getByText("Nadie visitó tu perfil en los últimos 30 días.")).toBeVisible();
  expect(errors).toEqual([]);
});

test("el cartel de avisos espera a que aceptes los términos", async ({ page, baseURL }) => {
  await logIn(page, await createAccount(baseURL!, "Tomi Términos"));
  let accepted = false;
  await page.route("**/api/me", async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    if (body.profile && !accepted) body.profile.termsVersion = "2026-12-01";
    await route.fulfill({ response: res, json: body });
  });
  await page.route("**/api/me/terms", async (route) => {
    accepted = true;
    await route.continue();
  });
  await page.goto("/grupos");
  const terms = page.getByRole("region", { name: "Términos y privacidad" });
  const notify = page.getByRole("region", { name: "Activar avisos" });
  await expect(terms).toBeVisible();
  // Está en la página, pero escondido
  await expect(page.locator('[aria-label="Activar avisos"]')).toBeAttached();
  await expect(notify).toBeHidden();
  await terms.getByRole("button", { name: "Leí y acepto" }).tap();
  await expect(terms).toHaveCount(0);
  await expect(notify).toBeVisible();
});
