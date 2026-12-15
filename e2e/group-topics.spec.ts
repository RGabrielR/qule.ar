import { expect, test } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 }, serviceWorkers: "block" });

for (const theme of ["oscuro", "penumbra"] as const) {
  test(`busca grupos por tema y zona, y separa los de cerca (${theme})`, async ({ page, baseURL }, info) => {
    const owner = await createAccount(baseURL!, "Dueño de temas");
    await page.addInitScript((mode) => {
      localStorage.setItem("mortero:tema", mode);
      localStorage.setItem("mortero:avisos-oculto", String(Date.now()));
    }, theme);
    await signIn(page, owner);
    const names = { formosa: uniqueName("Mates Formosa"), chaco: uniqueName("Mates Chaco"), kayak: uniqueName("Kayak Formosa") };
    for (const name of Object.values(names)) {
      await expect(await page.request.post("/api/groups", { headers: { Origin: baseURL! }, data: { name } })).toBeOK();
    }
    const link = (name: string) => page.getByRole("link", { name: new RegExp(name) });

    await page.goto("/grupos?ver=todos");
    const search = page.getByRole("searchbox", { name: "Buscar grupos" });
    await search.fill("fórmosa");
    await expect(link(names.formosa)).toBeVisible();
    const near = page.getByRole("heading", { name: "Cerca de Formosa" });
    await expect(near).toBeVisible();
    expect((await near.boundingBox())!.y).toBeGreaterThan((await link(names.formosa).boundingBox())!.y);
    expect((await near.boundingBox())!.y).toBeLessThan((await link(names.chaco).boundingBox())!.y);
    await info.attach(`cerca-${theme}`, { body: await page.screenshot(), contentType: "image/png" });

    await search.fill("deportes formosa");
    await expect(link(names.kayak)).toBeVisible();
    await expect(link(names.formosa)).toHaveCount(0);

    await search.fill("");
    await page.getByRole("button", { name: /^Filtrar por etiquetas/ }).click();
    const sheet = page.getByRole("dialog", { name: "Filtrar por etiquetas" });
    await expect(sheet.getByRole("heading", { name: "De dónde es" })).toBeVisible();
    await sheet.getByRole("button", { name: "#chaco", exact: true }).click();
    await sheet.getByRole("button", { name: "#formosa", exact: true }).click();
    await info.attach(`filtro-${theme}`, { body: await page.screenshot(), contentType: "image/png" });
    await sheet.getByRole("button", { name: "Aplicar", exact: true }).click();
    await expect(link(names.chaco)).toBeVisible();
    await expect(link(names.formosa)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
