import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 }, serviceWorkers: "block" });

for (const theme of ["oscuro", "penumbra"] as const) {
  test(`La administración general conserva datos por un posible delito (${theme})`, async ({ page, baseURL }) => {
    const owner = await createAccount(baseURL!, "Admin");
    await page.addInitScript((value) => {
      localStorage.setItem("mortero:tema", value);
      localStorage.setItem("mortero:avisos-oculto", String(Date.now()));
    }, theme);
    await signIn(page, owner);
    await page.route("**/api/me", async (route) => {
      const me = await (await route.fetch()).json();
      await route.fulfill({ json: { ...me, user: { ...me.user, isAdmin: true, access: ["owner"] } } });
    });
    await page.route("**/api/admin/stats", (route) => route.fulfill({ json: { users: 2, groups: 0, openReports: 0, suspended: 0, openAppeals: 0 } }));
    await page.route((url) => url.pathname === "/api/admin/reports", (route) => route.fulfill({ json: [] }));
    await page.route("**/api/admin/report-spam", (route) => route.fulfill({ json: { alerts: [], muted: [] } }));
    await page.route("**/api/admin/people", (route) => route.fulfill({ json: { more: false, people: [{
      id: "cuenta-de-prueba", name: "Luz", photo: null, joinedAt: "2026-10-01T12:00:00.000Z", owner: false, permissions: [],
      suspendedAt: null, suspendedUntil: null, suspendReason: null, hidden: false, openReports: 0,
    }] } }));
    const hold = {
      id: "caso-de-prueba", userId: "cuenta-de-prueba", name: "Luz", source: "manual", reason: "Avisaron por mail de un hecho grave", reports: 0,
      createdAt: "2026-12-23T12:00:00.000Z", accountDeletedAt: null, expiresAt: "2029-12-23T12:00:00.000Z",
    };
    let holds: unknown[] = [];
    await page.route("**/api/admin/holds", (route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: holds });
      expect(route.request().postDataJSON()).toEqual({ userId: "cuenta-de-prueba", reason: hold.reason, withId: "otra-cuenta" });
      holds = [hold, { ...hold, id: "caso-de-reporte", name: "Sol", source: "report", reports: 1, reason: "Reportes por amenazas o violencia", accountDeletedAt: "2026-12-23T12:00:00.000Z" }];
      return route.fulfill({ json: { id: hold.id } });
    });
    await page.route("**/api/admin/holds/caso-de-prueba/release", (route) => {
      holds = holds.slice(1);
      return route.fulfill({ json: { ok: true } });
    });

    await page.goto("/admin");
    await page.getByRole("tab", { name: "Personas" }).click();
    await page.getByRole("button", { name: "Conservar datos" }).click();
    const dialog = page.getByRole("dialog", { name: "Conservar datos de Luz" });
    const save = dialog.getByRole("button", { name: "Conservar datos" });
    await expect(save).toBeDisabled();
    await dialog.getByLabel("Qué pasó").fill(hold.reason);
    await dialog.getByLabel("ID de la otra persona (opcional)").fill("otra-cuenta");
    await save.click();
    await dialog.getByRole("button", { name: "Listo" }).click();

    await page.getByRole("tab", { name: "Datos conservados" }).click();
    const list = page.getByRole("list", { name: "Datos conservados" });
    await expect(list.getByText("La cuenta sigue abierta.")).toBeVisible();
    await expect(list.getByText("Depende de un reporte: si se descarta, se borra.")).toBeVisible();
    // El que depende de un reporte no se puede soltar desde acá
    await expect(list.getByRole("button", { name: "Dejar de conservar" })).toHaveCount(1);
    // Para extender hay que decir por qué
    await page.route("**/api/admin/holds/caso-de-prueba/extend", (route) => {
      expect(route.request().postDataJSON()).toEqual({ reason: "Hizo la denuncia", caseNumber: "" });
      return route.fulfill({ json: { expiresAt: hold.expiresAt } });
    });
    await list.getByRole("button", { name: "Extender un año" }).first().click();
    const extend = list.getByRole("button", { name: "Extender", exact: true });
    await expect(extend).toBeDisabled();
    await list.getByLabel("Por qué hace falta").fill("Hizo la denuncia");
    await page.screenshot({ path: test.info().outputPath(`extender-${theme}.png`) });
    await extend.click();
    await expect(extend).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await list.getByRole("button", { name: "Dejar de conservar" }).click();
    await list.getByRole("button", { name: "Borrar la copia" }).click();
    await expect(list.getByText("Avisaron por mail de un hecho grave")).toHaveCount(0);
  });
}
