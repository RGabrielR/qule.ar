import { expect, test, type Page } from "@playwright/test";
import { createAccount, logIn, openProfile, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });

const KEY = "mortero:gente";
const person = (i: number, more = {}) => ({
  id: `demo-${i}`, name: `Perfil ${i}`, age: 34, photo: null, coverPhoto: null, blur: false, photoAi: null,
  online: true, recent: true, favorite: true, distance: "a menos de 1 km", ...more,
});
const saved = (page: Page) => page.evaluate((key) => localStorage.getItem(key), KEY);
const tile = (page: Page, name: string) => page.locator(".nearby-page .grid").getByRole("link", { name: new RegExp(`^${name}(,|$)`) });

/** Grilla inventada, que se puede dejar esperando. */
async function fakeGrid(page: Page, first: unknown[]) {
  const grid = { people: first, release: () => {}, wait: Promise.resolve() };
  const hold = () => { grid.wait = new Promise<void>((resolve) => { grid.release = resolve; }); };
  await page.route(/\/api\/nearby\?/, async (route) => {
    await grid.wait;
    await route.fulfill({ json: { hasLocation: true, people: grid.people, nextOffset: null } }).catch(() => {});
  });
  return { grid, hold };
}

test("al abrir la app, Gente muestra lo último que viste y después se actualiza", async ({ page, baseURL }) => {
  const { grid, hold } = await fakeGrid(page, Array.from({ length: 40 }, (_, i) => person(i + 1)));
  await signIn(page, await createAccount(baseURL!, "Andrea Instante"));
  await expect(tile(page, "Perfil 40")).toBeAttached();

  // En el dispositivo queda lo mínimo: ni distancia, ni edad, ni quién está en línea, ni favoritos
  const stored = JSON.parse((await saved(page))!);
  expect(stored.people).toHaveLength(24);
  expect(Object.keys(stored.people[0]).sort()).toEqual(["blur", "coverPhoto", "id", "name", "photo", "photoAi"]);

  hold();
  grid.people = [person(2), person(50)];
  await page.reload();
  // El servidor todavía no contestó
  await expect(tile(page, "Perfil 1")).toBeVisible();
  await expect(tile(page, "Perfil 1")).toHaveAccessibleName("Perfil 1");
  await expect(page.locator(".nearby-page .skeleton")).toHaveCount(0);

  grid.release();
  await expect(tile(page, "Perfil 50")).toBeVisible();
  await expect(tile(page, "Perfil 1")).toHaveCount(0);
  await expect(tile(page, "Perfil 2")).toHaveAccessibleName("Perfil 2, a menos de 1 km, en línea");
});

test("lo guardado no se usa con otros filtros, vencido o en otra cuenta, y se borra al cerrar sesión", async ({ page, baseURL }) => {
  const { grid, hold } = await fakeGrid(page, [person(1)]);
  await signIn(page, await createAccount(baseURL!, "Andrea Guardado"));
  await expect(tile(page, "Perfil 1")).toBeVisible();
  const mine = JSON.parse((await saved(page))!);

  /** Abre la app con eso guardado, sin respuesta del servidor. */
  const openWith = async (change: object) => {
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [KEY, JSON.stringify({ ...mine, ...change })]);
    hold();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Gente", exact: true })).toBeVisible();
  };
  for (const change of [{ query: "online=1" }, { at: Date.now() - 25 * 3_600_000 }, { userId: "otra-cuenta" }, { hideExplicit: !mine.hideExplicit }]) {
    await openWith(change);
    await expect(page.locator(".nearby-page .skeleton").first()).toBeVisible();
    await expect(tile(page, "Perfil 1")).toHaveCount(0);
    grid.release();
    await expect(tile(page, "Perfil 1")).toBeVisible();
  }

  await page.goto("/yo/configuracion");
  await page.getByRole("button", { name: "Cerrar sesión", exact: true }).tap();
  await expect(page.getByRole("textbox", { name: "Email" })).toBeVisible();
  expect(await saved(page)).toBeNull();
});

test("a quien bloqueás no vuelve a aparecer, ni un instante", async ({ page, baseURL }) => {
  const me = await createAccount(baseURL!, "Bloquea Grilla");
  const other = await createAccount(baseURL!, "Bloqueada Grilla");
  await logIn(page, me);
  await openProfile(page, other);
  expect(await saved(page)).toContain(other.name);

  // Desde acá el servidor no contesta: lo que se ve es lo guardado
  await page.route(/\/api\/nearby\?/, () => {});
  await page.getByRole("button", { name: "Bloquear", exact: true }).tap();
  await page.getByRole("dialog").getByRole("button", { name: "Bloquear" }).tap();
  await expect(page).not.toHaveURL(/\/perfil\//);
  await expect(page.getByRole("heading", { name: "Gente", exact: true })).toBeVisible();
  await expect(tile(page, other.name)).toHaveCount(0);
  expect((await saved(page)) ?? "").not.toContain(other.name);
});

test("al cambiar si se tapan las fotos explícitas, Gente no muestra las de antes", async ({ page, baseURL }) => {
  await fakeGrid(page, [person(1)]);
  await signIn(page, await createAccount(baseURL!, "Andrea Tapadas"));
  await expect(tile(page, "Perfil 1")).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "Secciones" });
  await tabs.getByRole("link", { name: "Yo", exact: true }).tap();
  await page.getByRole("link", { name: "Configuración" }).tap();
  expect(await saved(page)).not.toBeNull();
  await page.getByRole("checkbox", { name: /Tapar fotos explícitas/ }).tap();
  await expect.poll(() => saved(page)).toBeNull();
  const asked = page.waitForRequest(/\/api\/nearby\?/);
  await tabs.getByRole("link", { name: "Gente", exact: true }).tap();
  await asked;
});
