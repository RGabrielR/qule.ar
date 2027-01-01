import { expect, test, type Page } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

const KEY = "mortero:cuenta";
const saved = (page: Page) => page.evaluate((key) => localStorage.getItem(key), KEY);
const tabs = (page: Page) => page.getByRole("navigation", { name: "Secciones" });

/** Deja esperando a /api/me, como con mala señal. */
async function holdMe(page: Page) {
  let release = () => {};
  const wait = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/me", async (route) => {
    await wait;
    await route.continue().catch(() => {});
  });
  return release;
}

test("al abrir la app, las listas aparecen sin esperar a la cuenta", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Andrea Rápida"));
  await expect.poll(() => saved(page)).not.toBeNull();
  const release = await holdMe(page);
  for (const [path, heading] of [["/", "Gente"], ["/mensajes", "Mensajes"], ["/grupos", "Grupos"]]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
  }
  release();
  await tabs(page).getByRole("link", { name: "Yo", exact: true }).click();
  await expect(page.getByRole("heading", { name: /^Andrea Rápida/ })).toBeVisible();
});

test("en el dispositivo queda solo lo mínimo de la cuenta, y se borra al cerrar sesión", async ({ page, baseURL }) => {
  const account = await createAccount(baseURL!, "Andrea Mínima");
  await signIn(page, account);
  await expect.poll(() => saved(page)).not.toBeNull();
  const stored = (await saved(page))!;
  expect(Object.keys(JSON.parse(stored)).sort()).toEqual(["at", "groupNotices", "hasLocation", "hideExplicit", "id", "incognito", "showDistance", "termsVersion"]);
  for (const secret of [account.email, account.name, "1990-01-01"]) expect(stored).not.toContain(secret);

  await page.goto("/yo/configuracion");
  await page.getByRole("button", { name: "Cerrar sesión", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Email" })).toBeVisible();
  expect(await saved(page)).toBeNull();
});

test("Editar perfil espera a la cuenta de verdad: nunca arranca en blanco", async ({ page, baseURL }) => {
  const account = await createAccount(baseURL!, "Andrea Edita");
  await signIn(page, account);
  await expect.poll(() => saved(page)).not.toBeNull();
  const release = await holdMe(page);
  await page.goto("/yo/editar");
  await expect(page.locator(".splash")).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  release();
  await expect(page.locator(`input[value="${account.name}"]`)).toBeVisible();
});

test("con la sesión vencida vuelve a Entrar y olvida lo guardado", async ({ page, context, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Andrea Vencida"));
  await expect.poll(() => saved(page)).not.toBeNull();
  await context.clearCookies();
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Email" })).toBeVisible();
  expect(await saved(page)).toBeNull();
});

test("si la cuenta quedó suspendida, se corta apenas contesta el servidor", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Andrea Suspendida"));
  await expect.poll(() => saved(page)).not.toBeNull();
  await page.route("**/api/me", async (route) => {
    const res = await route.fetch();
    const me = await res.json();
    await route.fulfill({ response: res, json: { ...me, profile: { ...me.profile, suspendedAt: new Date().toISOString() } } });
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Cerrar sesión" })).toBeVisible();
  await expect(tabs(page)).toHaveCount(0);
  expect(await saved(page)).toBeNull();
});

test("sin señal, la lista queda y la cuenta se confirma cuando vuelve", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Andrea Sin Señal"));
  await expect.poll(() => saved(page)).not.toBeNull();
  let online = false;
  await page.route("**/api/me", (route) => (online ? route.continue() : route.abort()));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Gente", exact: true })).toBeVisible();
  // Una pantalla que necesita la cuenta lo dice, y deja volver o reintentar
  await tabs(page).getByRole("link", { name: "Yo", exact: true }).click();
  await expect(page.getByText("No pudimos conectarnos")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("sin-conexion.png") });
  await page.getByRole("link", { name: "Volver a Gente" }).click();
  await expect(page.getByRole("heading", { name: "Gente", exact: true })).toBeVisible();
  await tabs(page).getByRole("link", { name: "Yo", exact: true }).click();
  online = true;
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByRole("heading", { name: /^Andrea Sin Señal/ })).toBeVisible();
});
