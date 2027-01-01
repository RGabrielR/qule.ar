import { expect, test, type Page } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });

const people = Array.from({ length: 60 }, (_, i) => ({
  id: `demo-${i}`, name: `Perfil ${i + 1}`, age: 30, photo: null, online: false, recent: false, favorite: false, distance: null,
}));

/** Grilla fija de 60 personas. Devuelve cuántas veces se pidió. */
async function fakeGrid(page: Page, hasLocation = true) {
  const asked = { count: 0 };
  await page.route(/\/api\/nearby\?/, async (route) => {
    asked.count++;
    await route.fulfill({ json: { hasLocation, people, nextOffset: null } });
  });
  return asked;
}

test("Gente vuelve al mismo lugar al cambiar de pestaña, y tocarla otra vez sube al principio", async ({ page, baseURL }) => {
  await page.addInitScript(() => localStorage.setItem("mortero:avisos-oculto", String(Date.now())));
  const asked = await fakeGrid(page);
  await signIn(page, await createAccount(baseURL!, "Andrea Lugar"));
  const tabs = page.getByRole("navigation", { name: "Secciones" });
  const gente = tabs.getByRole("link", { name: "Gente", exact: true });
  const grid = page.locator(".nearby-page");
  const top = () => grid.evaluate((el) => Math.round(el.scrollTop));
  await expect(page.getByRole("link", { name: "Perfil 60", exact: true })).toBeAttached();
  await grid.evaluate((el) => { el.scrollTop = 900; });

  for (const other of ["Mensajes", "Grupos", "Yo"]) {
    await tabs.getByRole("link", { name: other, exact: true }).tap();
    await expect(grid).toHaveCount(0);
    await gente.tap();
    await expect(grid).toBeVisible();
    // Un píxel de más o de menos es del redondeo del navegador, y no se suma con cada vuelta
    await expect.poll(async () => Math.abs(await top() - 900)).toBeLessThanOrEqual(1);
  }
  expect(asked.count).toBe(1);

  const url = page.url();
  const entries = await page.evaluate(() => history.length);
  await gente.tap();
  await expect.poll(top).toBe(0);
  expect(page.url()).toBe(url);
  expect(await page.evaluate(() => history.length)).toBe(entries);
});

test("sin ubicación, el cartel para compartirla sigue al volver y la grilla no se corre", async ({ page, baseURL }) => {
  await page.addInitScript(() => localStorage.setItem("mortero:avisos-oculto", String(Date.now())));
  await fakeGrid(page, false);
  await signIn(page, await createAccount(baseURL!, "Andrea Cartel"));
  const tabs = page.getByRole("navigation", { name: "Secciones" });
  const share = page.getByRole("button", { name: "Compartir", exact: true });
  await expect(share).toBeVisible();
  await page.locator(".nearby-page").evaluate((el) => { el.scrollTop = 900; });
  const place = () => page.getByRole("link", { name: "Perfil 30", exact: true }).evaluate((el) => el.getBoundingClientRect().top);
  const before = await place();
  await tabs.getByRole("link", { name: "Mensajes", exact: true }).tap();
  await expect(page.locator(".nearby-page")).toHaveCount(0);
  await tabs.getByRole("link", { name: "Gente", exact: true }).tap();
  await expect(share).toBeAttached();
  await expect.poll(async () => Math.abs(await place() - before)).toBeLessThanOrEqual(1);
});

test("al abrir la app, la grilla se pide una sola vez si seguís en la misma zona", async ({ page, context, baseURL }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: -34.6, longitude: -58.4 });
  await signIn(page, await createAccount(baseURL!, "Andrea Zona"));
  await expect(await page.request.put("/api/me/location", { headers: { Origin: baseURL! }, data: { lat: -34.6, lng: -58.4 } })).toBeOK();
  const asked = await fakeGrid(page);

  /** Abre la app como si hubiera pasado un rato y espera a que mande la ubicación sola. */
  const open = async () => {
    await page.evaluate(() => localStorage.removeItem("mortero:ubicacion"));
    asked.count = 0;
    const sent = page.waitForResponse((r) => r.url().endsWith("/api/me/location"));
    await page.reload();
    await sent;
    await expect(page.getByRole("link", { name: "Perfil 1", exact: true })).toBeVisible();
  };
  await open();
  await page.waitForTimeout(500);
  expect(asked.count).toBe(1);

  // En otra zona sí se vuelve a pedir
  await context.setGeolocation({ latitude: -34.7, longitude: -58.5 });
  await open();
  await expect.poll(() => asked.count).toBe(2);

  // Y al tocar el botón, siempre. Está arriba de los filtros: la barra de Gente tiene siempre Filtros (discusión #517)
  await expect(page.getByRole("button", { name: "Actualizar mi ubicación" })).toHaveCount(0);
  await page.getByRole("button", { name: "Filtros", exact: true }).tap();
  await page.getByRole("dialog", { name: "Filtros" }).getByRole("button", { name: "Actualizar mi ubicación" }).tap();
  await expect.poll(() => asked.count).toBe(3);
  await expect(page.getByRole("dialog", { name: "Filtros" }).getByRole("button", { name: "Actualizada" })).toBeVisible();
});
