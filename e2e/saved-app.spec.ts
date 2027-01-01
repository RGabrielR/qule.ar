import { expect, test, type Page } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

// El service worker de verdad (apps/web/public/sw.js). En el resto de las pruebas está bloqueado.
test.use({ serviceWorkers: "allow" });

const CACHE = "app-1";
const savedPaths = (page: Page) => page.evaluate(async (name) =>
  (await caches.has(name)) ? (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname).sort() : [], CACHE);
const savedPage = (page: Page) => page.evaluate(async (name) => (await (await caches.open(name)).match("/"))?.text(), CACHE);
/** Cambia la página guardada, como si fuera de otra versión. */
const alterSaved = (page: Page, from: string, to: string) => page.evaluate(async ([name, a, b]) => {
  const cache = await caches.open(name);
  const res = (await cache.match("/"))!;
  await cache.put("/", new Response((await res.text()).replace(a, b), { headers: res.headers }));
}, [CACHE, from, to]);
const login = (page: Page) => page.getByRole("textbox", { name: "Email" });

async function openFirst(page: Page) {
  await page.goto("/entrar");
  await expect(login(page)).toBeVisible();
  await expect.poll(() => savedPaths(page)).toContain("/");
  await page.waitForFunction(() => navigator.serviceWorker.controller);
}

test("abre sin conexión, y en el dispositivo solo queda el arranque de la app", async ({ page, context, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Andrea Guardada"));
  await page.getByRole("link", { name: "Yo", exact: true }).click();
  await expect.poll(() => savedPaths(page)).toContain("/");
  const paths = await savedPaths(page);
  expect(paths.filter((p) => p !== "/" && !p.startsWith("/assets/"))).toEqual([]);
  expect(paths.some((p) => p.endsWith(".js"))).toBe(true);
  await page.waitForFunction(() => navigator.serviceWorker.controller);

  await context.setOffline(true);
  await page.goto("/privacidad");
  await expect(page.locator("#root")).not.toBeEmpty();
  // El API no se guarda nunca
  expect(await page.evaluate(() => fetch("/api/me").then(() => "contestó", () => "sin conexión"))).toBe("sin conexión");
});

test("la página nueva se baja por detrás y queda para la próxima vez", async ({ page }) => {
  await openFirst(page);
  await alterSaved(page, "<title>", "<meta name=\"vieja\"><title>");
  await page.goto("/entrar");
  await expect(login(page)).toBeVisible();
  await expect(page.locator("meta[name=vieja]")).toHaveCount(1);
  await expect.poll(() => savedPage(page)).not.toContain("name=\"vieja\"");
  await page.goto("/entrar");
  await expect(login(page)).toBeVisible();
  await expect(page.locator("meta[name=vieja]")).toHaveCount(0);
});

test("si falta un archivo de lo guardado, abre desde el servidor", async ({ page }) => {
  await openFirst(page);
  await alterSaved(page, /\/assets\/index-[\w-]+\.js/.exec((await savedPage(page))!)![0], "/assets/index-vieja.js");
  await page.goto("/entrar");
  await expect(login(page)).toBeVisible();
  await expect.poll(() => savedPage(page)).not.toContain("index-vieja.js");
});

test("\"actualizar\" pide la página al servidor aunque haya una guardada", async ({ page }) => {
  await openFirst(page);
  await alterSaved(page, "<title>", "<meta name=\"vieja\"><title>");
  await page.goto("/entrar?actualizar=nueva-1");
  await expect(login(page)).toBeVisible();
  await expect(page.locator("meta[name=vieja]")).toHaveCount(0);
  await expect(page).toHaveURL(/\/entrar$/);
});

test("con una versión nueva se actualiza sola al abrir, una vez, y si ya tocaste algo pregunta", async ({ page, context }) => {
  await openFirst(page);
  let loads = 0;
  page.on("load", () => { loads++; });
  let release = () => {};
  let wait = Promise.resolve();
  await context.route("**/version.json", async (route) => { await wait; await route.fulfill({ json: { version: "nueva-1" } }).catch(() => {}); });
  await page.goto("/entrar");
  await expect.poll(() => loads).toBe(2);
  await expect(login(page)).toBeVisible();
  await page.waitForTimeout(500);
  expect(loads).toBe(2);

  await page.evaluate(() => localStorage.removeItem("mortero:version-nueva"));
  wait = new Promise((resolve) => { release = resolve; });
  await page.goto("/entrar");
  await login(page).fill("algo escrito");
  await login(page).press("End");
  release();
  await expect(page.getByText("Hay una versión nueva")).toBeVisible();
  await expect(login(page)).toHaveValue("algo escrito");
});

test("apagada desde el servidor, borra lo guardado", async ({ page, context }) => {
  await openFirst(page);
  await context.route((url) => url.pathname === "/", async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), "x-saved-app": "off" } });
  });
  await page.goto("/entrar");
  await expect(login(page)).toBeVisible();
  await expect.poll(() => savedPaths(page)).toEqual([]);
  await page.goto("/entrar");
  await expect(login(page)).toBeVisible();
  await page.waitForTimeout(300);
  expect(await savedPaths(page)).toEqual([]);
});
