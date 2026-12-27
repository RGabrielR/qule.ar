import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 }, serviceWorkers: "block" });

const SETTINGS = /\/assets\/Settings-.*\.js$/;

test("al entrar no se bajan Moderación ni lo legal, y las de todos los días bajan solas después", async ({ page, baseURL }) => {
  const scripts: string[] = [];
  page.on("request", (r) => { if (r.url().endsWith(".js")) scripts.push(r.url().split("/").pop()!); });
  await signIn(page, await createAccount(baseURL!, "Ana Carga"));
  await expect.poll(() => scripts.some((s) => s.startsWith("Settings-")), { timeout: 10_000 }).toBe(true);
  expect(scripts.filter((s) => /^(Admin|Legal|terminos|Onboarding)-/.test(s))).toEqual([]);
});

test("si una pantalla no se puede bajar, ofrece reintentar", async ({ page, baseURL }) => {
  await page.route(SETTINGS, (route) => route.abort());
  await signIn(page, await createAccount(baseURL!, "Ana Sin Señal"));
  await page.getByRole("link", { name: "Yo", exact: true }).click();
  await page.locator('a[href="/yo/configuracion"]').first().click();
  await expect(page.getByText("No se pudo abrir esta pantalla")).toBeVisible();
  await page.unroute(SETTINGS);
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByRole("heading", { name: "Notificaciones" })).toBeVisible();
});

test("si salió una versión nueva y el archivo ya no existe, se recarga sola en la misma pantalla", async ({ page, baseURL }) => {
  // Como hace el servidor con un archivo que ya no está: devuelve index.html. Después de recargar, el nuevo sí está.
  let gone = true;
  await page.route(SETTINGS, (route) => gone ? route.fulfill({ contentType: "text/html", body: "<!doctype html>" }) : route.continue());
  await signIn(page, await createAccount(baseURL!, "Ana Versión"));
  await page.getByRole("link", { name: "Yo", exact: true }).click();
  await page.route("**/version.json", async (route) => {
    gone = false;
    await route.fulfill({ json: { version: "otra" } });
  });
  const reloaded = page.waitForEvent("load");
  await page.locator('a[href="/yo/configuracion"]').first().click();
  await reloaded;
  await expect(page).toHaveURL(/\/yo\/configuracion$/);
  await expect(page.getByRole("heading", { name: "Notificaciones" })).toBeVisible();
});

test("si después de recargar el archivo sigue sin estar, ofrece reintentar en vez de recargar sin parar", async ({ page, baseURL }) => {
  await page.route(SETTINGS, (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
  await signIn(page, await createAccount(baseURL!, "Ana Página Vieja"));
  await page.route("**/version.json", (route) => route.fulfill({ json: { version: "otra" } }));
  let loads = 0;
  page.on("load", () => { loads++; });
  await page.getByRole("link", { name: "Yo", exact: true }).click();
  await page.locator('a[href="/yo/configuracion"]').first().click();
  await expect(page.getByText("No se pudo abrir esta pantalla")).toBeVisible();
  expect(loads).toBe(1);
});
