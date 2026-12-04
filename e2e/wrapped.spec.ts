import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 } });

// Las opciones de verdad se eligen en la discusión: acá el API se simula con una edición de prueba
const STATE = {
  edition: "prueba-e2e", phase: "open", startsAt: "2026-12-18T03:00:00Z", endsAt: "2026-12-19T03:00:00Z", voted: [] as string[],
  categories: [
    { id: "mama-del-pop", title: "Mamá del pop", options: [{ id: "a", label: "Opción A" }, { id: "b", label: "Opción B" }] },
    { id: "temazo", title: "Temazo del año", options: [{ id: "x", label: "Tema X" }, { id: "y", label: "Tema Y" }] },
  ],
};

for (const theme of ["oscuro", "penumbra"]) {
  test(`los Wrapped: votar, saltear y cerrar sin que vuelva (${theme}, 375 px)`, async ({ page, baseURL }) => {
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    const votes: unknown[] = [];
    await page.route("**/api/wrapped", (route) => route.fulfill({ json: STATE }));
    await page.route("**/api/wrapped/vote", async (route) => {
      votes.push(route.request().postDataJSON());
      await route.fulfill({ json: { ok: true, already: false } });
    });
    await signIn(page, await createAccount(baseURL!, `Vota Wrapped ${theme}`));

    const card = page.getByRole("region", { name: "Los Wrapped de qule.ar" });
    await expect(card).toBeVisible();
    await expect(card.getByRole("group", { name: "Mamá del pop" })).toBeVisible();
    await expect(card).toContainText("1 de 2");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    await page.screenshot({ path: test.info().outputPath(`wrapped-${theme}.png`) });

    // Un toque vota y pasa a la siguiente categoría
    await card.getByRole("button", { name: "Opción B" }).click();
    expect(votes).toEqual([{ categoryId: "mama-del-pop", optionId: "b" }]);
    await expect(card.getByRole("group", { name: "Temazo del año" })).toBeVisible();

    // Saltear no vota
    await card.getByRole("button", { name: "Saltear" }).click();
    expect(votes).toHaveLength(1);
    await expect(card.getByRole("status")).toContainText("¡Gracias por votar!");

    // Cerrar la saca y no vuelve
    await card.getByRole("button", { name: "Cerrar" }).click();
    await expect(card).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("button", { name: /^Filtros/ })).toBeVisible();
    await expect(card).toHaveCount(0);
  });
}

test("los Wrapped no aparecen si no hay votación abierta", async ({ page, baseURL }) => {
  await page.route("**/api/wrapped", (route) => route.fulfill({ json: { ...STATE, phase: "closed" } }));
  await signIn(page, await createAccount(baseURL!, "Sin Wrapped"));
  await expect(page.getByRole("button", { name: /^Filtros/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Los Wrapped de qule.ar" })).toHaveCount(0);
});
