import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

const PHOTO = "apps/web/public/icon-512.png";

/** Crea la cuenta y el perfil desde la pantalla, como cualquier persona. */
async function register(page: Page) {
  await page.goto("/entrar");
  await page.getByRole("tab", { name: "Crear cuenta", exact: true }).click();
  await page.getByRole("textbox", { name: "Nombre", exact: true }).fill("Luz Nueva");
  await page.getByRole("textbox", { name: "Email", exact: true }).fill(`${randomUUID()}@example.test`);
  await page.getByLabel("Contraseña", { exact: true }).fill(randomUUID());
  await page.getByRole("button", { name: "Crear cuenta", exact: true }).click();
  await page.getByLabel(/Fecha de nacimiento/).fill("1990-01-01");
  await page.getByRole("checkbox", { name: /Confirmo que tengo 18/ }).check();
  await page.getByRole("button", { name: "Leer los Términos y condiciones" }).click();
  await page.getByRole("checkbox", { name: /Leí los Términos/ }).check();
  await page.getByRole("button", { name: "Entrar a qule.ar", exact: true }).click();
  await expect(page).toHaveURL(/\/empezar$/);
}

const me = async (page: Page) => (await page.request.get("/api/me")).json();
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

for (const theme of ["oscuro", "penumbra"]) {
  test(`después del registro: foto, ubicación y un grupo con movimiento (${theme})`, async ({ page, context, browser, baseURL }, info) => {
    const origin = baseURL!;
    const owner = await browser.newPage({ baseURL });
    await signIn(owner, await createAccount(origin, "Dueño"));
    const name = `Mates ${randomUUID().slice(0, 8)}`;
    const created = await owner.request.post("/api/groups", { headers: { Origin: origin }, data: { name } });
    const { id } = await created.json();
    await expect(await owner.request.post(`/api/groups/${id}/messages`, { headers: { Origin: origin }, data: { body: "Hola" } })).toBeOK();
    await owner.close();

    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: -34.6, longitude: -58.4 });
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    // Se sugieren pocos grupos, al azar: con los que dejan las otras pruebas, este podría no salir. Se acota por nombre.
    await page.route(/\/api\/groups\/all\?activos=1/, (route) => route.continue({ url: `${route.request().url()}&q=${encodeURIComponent(name)}` }));
    await register(page);
    const shot = async (step: string) => {
      await fits(page);
      await page.screenshot({ path: info.outputPath(`${step}.png`), fullPage: true });
    };

    await expect(page.getByRole("heading", { name: "Subí una foto" })).toBeVisible();
    await shot("1-foto");
    await page.locator('input[type="file"]').setInputFiles(PHOTO);
    await page.getByRole("button", { name: "Subir foto", exact: true }).click();
    await expect(page.getByRole("heading", { name: "¡Quedó!" })).toBeVisible();
    await expect(page.getByRole("img", { name: "Tu foto" })).toBeVisible();
    await shot("2-foto-lista");
    await page.getByRole("button", { name: "Seguir", exact: true }).click();

    await expect(page.getByRole("heading", { name: "Mirá quién está cerca" })).toBeFocused();
    await shot("3-ubicacion");
    await page.getByRole("button", { name: "Compartir mi ubicación" }).click();

    await expect(page.getByRole("heading", { name: "Sumate a la charla" })).toBeVisible();
    const state = await me(page);
    expect(state.photos).toHaveLength(1);
    expect(state.profile.hasLocation).toBe(true);
    const group = page.getByRole("listitem").filter({ hasText: name });
    await expect(group).toBeVisible();
    await shot("4-grupos");
    await group.getByRole("button", { name: "Pedir ingreso" }).click();
    await page.getByRole("button", { name: "Mandar solicitud", exact: true }).click();
    await expect(group.getByText("Solicitud enviada")).toBeVisible();

    await page.getByRole("link", { name: "Ver quién está" }).click();
    await expect(page).toHaveURL(/\/cerca$/);
    // Los pasos no quedan atrás: volver no los muestra de nuevo
    await page.goBack();
    await expect(page).not.toHaveURL(/\/empezar$/);
  });
}

test("se puede saltear todo, y no se guarda nada que la persona no dio", async ({ page }) => {
  await register(page);
  await page.getByRole("button", { name: "Ahora no" }).click();
  await expect(page.getByRole("heading", { name: "Mirá quién está cerca" })).toBeVisible();
  await page.getByRole("link", { name: "Saltear todo y entrar" }).click();
  await expect(page).toHaveURL(/\/cerca$/);
  const state = await me(page);
  expect(state.photos).toHaveLength(0);
  expect(state.profile.hasLocation).toBe(false);
});

test("si el navegador no da permiso para la ubicación, lo explica y se puede seguir", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (_ok, fail) => fail?.({ code: 1, message: "denied" } as GeolocationPositionError);
  });
  await register(page);
  await page.getByRole("button", { name: "Ahora no" }).click();
  await page.getByRole("button", { name: "Compartir mi ubicación" }).click();
  await expect(page.getByRole("alert")).toContainText("El navegador no nos dio permiso");
  await fits(page);
  await page.getByRole("button", { name: "Seguir sin ubicación" }).click();
  await expect(page.getByRole("heading", { name: "Sumate a la charla" })).toBeVisible();
});
