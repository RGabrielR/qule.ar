import { expect, request, test } from "@playwright/test";
import sharp from "sharp";
import { createAccount, signIn } from "./fixtures";

for (const theme of ["oscuro", "penumbra"]) {
  test(`Para ya: se avisa una vez por día, se ve en Gente y en el perfil, y se puede terminar (${theme})`, async ({ page, browser, baseURL }) => {
    test.setTimeout(60_000);
    const ana = await createAccount(baseURL!, "Ari Ganas");
    const beto = await createAccount(baseURL!, "Beto Mira");
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    await signIn(page, ana);
    await page.getByRole("link", { name: "Para ya", exact: true }).click();
    await page.getByRole("button", { name: "Estoy para ya" }).click();

    const sheet = page.getByRole("dialog", { name: "Estoy para ya" });
    await sheet.getByLabel("Descripción").fill("Con lugar y con mate, ahora");
    const buffer = await sharp({ create: { width: 600, height: 800, channels: 3, background: "teal" } }).png().toBuffer();
    await sheet.getByLabel("Elegir fotos").setInputFiles([1, 2].map((n) => ({ name: `${n}.png`, mimeType: "image/png", buffer })));
    await sheet.getByRole("button", { name: "Sacar la foto 2" }).click();
    if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/pq-hoja-${theme}.png` });
    await sheet.getByRole("button", { name: "Arrancar" }).click();
    await expect(sheet).toBeHidden();
    const mine = page.getByRole("region", { name: "Tu aviso" });
    await expect(mine).toContainText("Estás para ya");
    await expect(mine.getByRole("button", { name: "Foto 1" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

    // Otra persona lo ve en la pestaña, en la grilla y en el perfil
    const context = await browser.newContext({ baseURL, viewport: { width: 375, height: 812 }, reducedMotion: "reduce" });
    try {
      const other = await context.newPage();
      await other.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
      await signIn(other, beto);
      const tile = other.getByRole("link", { name: new RegExp(`^${ana.name},.*está para ya`) });
      await expect(tile).toBeVisible();
      if (process.env.OUT) await other.screenshot({ path: `${process.env.OUT}/pq-grilla-${theme}.png` });
      await other.getByRole("link", { name: "Para ya", exact: true }).click();
      const card = other.getByRole("article", { name: ana.name });
      await expect(card).toContainText("Con lugar y con mate, ahora");
      const photo = card.getByRole("button", { name: "Foto 1" }).locator("img");
      // Por defecto las fotos explícitas van tapadas: acá se ven recién al pedirlas
      await expect(card.getByRole("button", { name: "Foto 1" })).toHaveCount(0);
      await card.getByRole("button", { name: "Ver la foto" }).click();
      await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
      expect(await other.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
      if (process.env.OUT) await other.screenshot({ path: `${process.env.OUT}/pq-lista-${theme}.png` });
      const src = (await photo.getAttribute("src"))!;
      const file = await other.request.get(src);
      expect(file.headers()["cache-control"]).toBe("no-store");

      // Sin sesión no se ve
      const anon = await request.newContext({ baseURL });
      expect((await anon.get(src)).status()).toBe(401);
      await anon.dispose();

      await card.getByRole("link").click();
      const section = other.getByRole("region", { name: "Para ya" });
      await expect(section).toContainText("Está para ya");
      if (process.env.OUT) { await section.scrollIntoViewIfNeeded(); await other.screenshot({ path: `${process.env.OUT}/pq-perfil-${theme}.png` }); }

      await other.goto("/cerca/para-ya");
      await expect(card).toBeVisible();

      // Filtros: la foto que subió a Para ya cuenta aunque su perfil no tenga, y quedan guardados
      await other.getByRole("button", { name: "Filtros", exact: true }).click();
      const filters = other.getByRole("dialog", { name: "Filtros" });
      await filters.getByRole("button", { name: "Más recientes" }).click();
      await filters.getByLabel("Solo con foto").check();
      await expect(filters.getByRole("slider", { name: "Distancia" })).toBeDisabled(); // no compartió su ubicación
      await filters.getByRole("button", { name: "Aplicar" }).click();
      await expect(other.getByText("Ordenado por: más recientes")).toBeVisible();
      await expect(card).toBeVisible();
      await other.reload();
      await expect(other.getByRole("button", { name: "Filtros · 1" })).toBeVisible();
      await expect(card).toBeVisible();
      expect(await other.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

      // Al terminar desaparece para todo el mundo y no hay otra hasta mañana
      await mine.getByRole("button", { name: "Terminar ahora" }).click();
      await expect(mine).toContainText("Ya usaste tu media hora de hoy");
      expect((await other.request.get(src)).status()).toBe(404);
      // Sin botón de actualizar: la lista se renueva al volver a la app (ver ParaYa.tsx)
      await expect(other.getByRole("button", { name: "Actualizar", exact: true })).toHaveCount(0);
      await other.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await expect(card).toHaveCount(0);
      expect((await page.request.post("/api/para-ya", { data: { text: "" }, headers: { Origin: baseURL! } })).status()).toBe(409);
    } finally {
      await context.close();
    }
  });
}
