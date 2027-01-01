import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { createAccount, openProfile, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 }, reducedMotion: "reduce" });

for (const theme of ["oscuro", "penumbra"]) {
  test(`reportar un perfil con una captura (${theme}, 375 px)`, async ({ page, baseURL }) => {
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    const target = await createAccount(baseURL!, "Reportada Captura");
    await signIn(page, await createAccount(baseURL!, "Reporta Captura"));
    await page.getByRole("region", { name: "Activar avisos" }).getByRole("button", { name: "Ahora no" }).click();
    await openProfile(page, target);
    await page.getByRole("button", { name: "Reportar", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: /^Reportar a/ });
    const field = dialog.getByLabel(/^Adjuntá una captura/);

    // Por menores no se adjunta nada
    await dialog.getByRole("button", { name: "Parece menor de 18" }).click();
    await expect(field).toHaveCount(0);
    await dialog.getByRole("button", { name: "Molesta o insiste" }).click();
    await field.setInputFiles({
      name: "captura.png", mimeType: "image/png",
      buffer: await sharp({ create: { width: 300, height: 600, channels: 3, background: "#884433" } }).png().toBuffer(),
    });
    await dialog.getByLabel(/^Contanos qué pasó/).fill("Contexto sintético para el reporte: qué pasó, dónde fue y cuándo. ".repeat(2));
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await field.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/reporte-captura-${theme}.png` });
    await dialog.getByRole("button", { name: "Reportar", exact: true }).click();
    await expect(page.getByText("Gracias por avisar")).toBeVisible();

    await page.goto("/yo/reportes");
    await page.getByRole("link", { name: /Reportada Captura/ }).click();
    await expect(page.getByText("Adjuntaste una captura.")).toBeVisible();
  });

  test(`Moderación: la captura arranca pixelada y nítida se puede leer (${theme}, 375 px)`, async ({ page, baseURL }) => {
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    await signIn(page, await createAccount(baseURL!, "Modera Captura"));
    await page.route((url) => url.pathname === "/api/me", async (route) => {
      const me = await (await route.fetch()).json();
      await route.fulfill({ json: { ...me, user: { ...me.user, isAdmin: true, access: ["reports", "photoVerification"] } } });
    });
    await page.route((url) => url.pathname === "/api/admin/stats", (route) =>
      route.fulfill({ json: { users: 10, groups: 2, openReports: 2, suspended: 0, openAppeals: 0 } }));
    await page.route((url) => url.pathname === "/api/admin/report-spam", (route) => route.fulfill({ json: { alerts: [], muted: [] } }));
    const now = new Date().toISOString();
    const report = (n: number, capture: string) => ({
      id: `rep${n}`, subject: `persona:u${n}`, subjectReporters: 1, reporterMuted: false, reason: "acoso", details: "Insiste después del bloqueo",
      status: "open", urgent: false, automatic: false, targetAutoHidden: false, targetAutoSuspendAt: null, resolution: null,
      createdAt: now, messageId: null, messageKind: null, message: null,
      reporter: null, reporterHidden: true, target: { id: `u${n}`, name: `Cuenta ${n}`, age: 30, photo: null }, group: null,
      evidenceFiles: 1, photoVerification: false, photoEvidence: true, capture, targetSuspendedAt: null, targetReportCount: 1, photos: 0,
    });
    await page.route((url) => url.pathname === "/api/admin/reports", (route) => route.fulfill({ json: [report(1, "ver"), report(2, "sin permiso")] }));
    await page.route((url) => url.pathname === "/api/admin/reports/rep1/capture", async (route) => {
      const level = Number(new URL(route.request().url()).searchParams.get("nivel"));
      const body = await sharp({ create: { width: level < 3 ? 240 : 600, height: level < 3 ? 480 : 1200, channels: 3, background: ["#552222", "#884433", "#bb7755", "#eeccaa"][level] } }).webp().toBuffer();
      await route.fulfill({ body, contentType: "image/webp" });
    });

    await page.goto("/admin");
    await expect(page.getByText("Hay una captura adjunta.")).toBeVisible();
    for (const step of ["muy pixelada", "pixelada", "casi nítida"]) {
      const button = page.getByRole("button", { name: new RegExp(`^Captura 1, ${step}`) });
      await expect(button).toBeEnabled();
      await button.click();
    }
    const clear = page.getByRole("button", { name: "Captura 1, nítida" });
    await expect(clear).toBeVisible();
    // Nítida ocupa el ancho de la tarjeta, no un cuadradito
    await expect.poll(async () => (await clear.boundingBox())!.height).toBeGreaterThan(500);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await clear.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/moderacion-captura-${theme}.png` });
  });
}
