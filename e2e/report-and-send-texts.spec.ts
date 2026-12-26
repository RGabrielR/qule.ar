import { expect, test } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 }, reducedMotion: "reduce" });

for (const theme of ["oscuro", "penumbra"]) {
  test(`Mis reportes dice el motivo como se eligió, y un reporte cerrado no parece sin revisar (${theme})`, async ({ page, baseURL }) => {
    const reporter = await createAccount(baseURL!, "Iris Reporta");
    const reported = await createAccount(baseURL!, "Teo Reportado");
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    await signIn(page, reporter);
    const people = (await (await page.request.get("/api/nearby")).json()).people as { id: string; name: string }[];
    const target = people.find((p) => p.name === reported.name)!;
    const details = "Ofrece servicios en el perfil y, al escribirle, contestó con una lista de precios. Es un reporte inventado para esta prueba.";
    await expect(await page.request.post("/api/reports", {
      headers: { Origin: baseURL! }, data: { userId: target.id, reason: "venta o drogas", details },
    })).toBeOK();

    await page.goto("/yo/reportes");
    const row = page.getByRole("link", { name: new RegExp(reported.name) });
    await expect(row).toContainText("Ofrece ventas o servicios · En revisión");
    await row.click();
    await expect(page.getByText("Motivo: Ofrece ventas o servicios")).toBeVisible();
    await expect(page.locator(".seen")).toHaveText("En revisión");

    // Lo mismo cuando Moderación ya lo cerró
    await page.route("**/api/me/reportes/*", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), open: false } });
    });
    await page.reload();
    await expect(page.locator(".seen")).toHaveText("Moderación ya cerró este reporte. Por privacidad, no contamos qué se decidió.");
    await expect(page.getByText("venta o drogas")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await page.screenshot({ path: test.info().outputPath(`reporte-cerrado-${theme}.png`), animations: "disabled" });
  });

  test(`si un mensaje no sale, se ve por qué (${theme})`, async ({ page, baseURL }) => {
    const owner = await createAccount(baseURL!, "Nina Nueva");
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    await signIn(page, owner);
    const created = await page.request.post("/api/groups", { data: { name: uniqueName("Links de prueba") }, headers: { Origin: baseURL! } });
    await expect(created).toBeOK();
    await page.goto(`/grupos/${(await created.json()).id}`);
    const box = page.getByRole("textbox", { name: /^Mensaje para/ });
    await box.fill("Mi cuenta: https://example.com/nina");
    await page.getByRole("button", { name: "Mandar", exact: true }).click();
    const failure = page.locator(".send-failure");
    await expect(failure).toContainText("Las cuentas nuevas no pueden mandar links en grupos durante las primeras 24 h");
    // Reintentar daría lo mismo: solo se puede descartar
    await expect(failure.getByRole("button", { name: "Reintentar" })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await page.screenshot({ path: test.info().outputPath(`no-salio-${theme}.png`), animations: "disabled" });
    await failure.getByRole("button", { name: "Descartar mensaje" }).click();
    await expect(failure).toHaveCount(0);

    // Con una falla del servidor, el texto de siempre y se puede reintentar
    await page.route("**/api/groups/*/messages", (route) => route.request().method() === "POST"
      ? route.fulfill({ status: 500, json: { error: "Algo salió mal" } }) : route.continue());
    await box.fill("Hola");
    await page.getByRole("button", { name: "Mandar", exact: true }).click();
    await expect(failure).toContainText("No se pudo enviar.");
    await expect(failure.getByRole("button", { name: "Reintentar" })).toBeVisible();
  });
}
