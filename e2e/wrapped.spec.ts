import { expect, test } from "@playwright/test";
import { WRAPPED } from "@mortero/shared/wrapped";
import { createAccount, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 } });

// Las opciones de verdad se eligen en la discusión: acá el API se simula, y el reloj se pone dentro de las 24 horas
const DURING = new Date(Date.parse(WRAPPED.startsAt) + 3_600_000);
const STATE = {
  edition: "prueba-e2e", endsAt: WRAPPED.endsAt, voted: [] as string[],
  categories: [
    { id: "mama-del-pop", title: "Mamá del pop", options: [{ id: "a", label: "Opción A" }, { id: "b", label: "Opción B" }] },
    { id: "temazo", title: "Temazo del año", options: [{ id: "x", label: "Tema X" }, { id: "y", label: "Tema Y" }] },
  ],
};

for (const theme of ["oscuro", "penumbra"]) {
  test(`los Wrapped en el general: votar, saltear y cerrar sin que vuelva (${theme}, 375 px)`, async ({ page, baseURL }) => {
    await page.clock.setFixedTime(DURING);
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    const votes: unknown[] = [];
    await page.route("**/api/wrapped", (route) => route.fulfill({ json: STATE }));
    await page.route("**/api/wrapped/vote", async (route) => {
      votes.push(route.request().postDataJSON());
      await route.fulfill({ json: { ok: true, already: false } });
    });
    await signIn(page, await createAccount(baseURL!, `Vota Wrapped ${theme}`));

    // En Gente no aparece: no se mete en la navegación de quien no usa el general
    const card = page.getByRole("region", { name: "Los Wrapped de qule.ar" });
    await expect(page.getByRole("button", { name: /^Filtros/ })).toBeVisible();
    await expect(card).toHaveCount(0);

    await page.goto("/grupos/general");
    await expect(card).toBeVisible();
    await expect(card.getByRole("group", { name: "Mamá del pop" })).toBeVisible();
    await expect(card).toContainText("1 de 2");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    await page.screenshot({ path: test.info().outputPath(`wrapped-${theme}.png`) });

    // Un toque vota y pasa a la siguiente categoría
    await card.getByRole("button", { name: "Opción B" }).click();
    // El voto sale en un pedido: se espera a que llegue, sin dar por hecho que ya llegó al soltar el clic
    await expect.poll(() => votes).toEqual([{ categoryId: "mama-del-pop", optionId: "b" }]);
    await expect(card.getByRole("group", { name: "Temazo del año" })).toBeVisible();

    // Saltear no vota
    await card.getByRole("button", { name: "Saltear" }).click();
    expect(votes).toHaveLength(1);
    await expect(card.getByRole("status")).toContainText("¡Gracias por votar!");

    // Cerrar la saca y no vuelve
    await card.getByRole("button", { name: "Cerrar" }).click();
    await expect(card).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("log", { name: "Mensajes del grupo" })).toBeVisible();
    await expect(card).toHaveCount(0);
  });
}

test("fuera de las 24 horas los Wrapped ni se consultan", async ({ page, baseURL }) => {
  await page.clock.setFixedTime(new Date(Date.parse(WRAPPED.startsAt) - 86_400_000));
  let asked = 0;
  await page.route("**/api/wrapped", (route) => {
    asked++;
    return route.fulfill({ json: STATE });
  });
  await signIn(page, await createAccount(baseURL!, "Sin Wrapped"));
  await page.goto("/grupos/general");
  await expect(page.getByRole("log", { name: "Mensajes del grupo" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Los Wrapped de qule.ar" })).toHaveCount(0);
  expect(asked).toBe(0);
});

test("los Wrapped con las nominadas de verdad entran en 375 px", async ({ page, baseURL }) => {
  await page.clock.setFixedTime(DURING);
  await page.route("**/api/wrapped", (route) =>
    route.fulfill({ json: { edition: WRAPPED.id, endsAt: WRAPPED.endsAt, categories: WRAPPED.categories, voted: [] } }));
  await page.route("**/api/wrapped/vote", (route) => route.fulfill({ json: { ok: true, already: false } }));
  await signIn(page, await createAccount(baseURL!, "Nominadas Wrapped"));
  await page.goto("/grupos/general");
  const card = page.getByRole("region", { name: "Los Wrapped de qule.ar" });
  // Todas las categorías, una por una, sin que nada se salga de la pantalla
  for (const [i, category] of WRAPPED.categories.entries()) {
    await expect(card.getByRole("group", { name: category.title })).toBeVisible();
    await expect(card).toContainText(`${i + 1} de ${WRAPPED.categories.length}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    if (category.id === "tema-para-llorar") await page.screenshot({ path: test.info().outputPath("wrapped-nominadas.png") });
    await card.getByRole("button", { name: new RegExp(`^${category.options[0]!.label}`) }).click();
  }
  await expect(card.getByRole("status")).toContainText("¡Gracias por votar!");
});
