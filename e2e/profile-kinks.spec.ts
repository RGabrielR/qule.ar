import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 } });

for (const theme of ["oscuro", "penumbra"]) {
  test(`los morbos se eligen en el perfil, se ven y filtran Gente (${theme})`, async ({ page, browser, baseURL }, info) => {
    const owner = await createAccount(baseURL!, "Elige Morbo");
    const other = await createAccount(baseURL!, "Sin Morbo");
    const setup = (t: string) => {
      localStorage.setItem("mortero:tema", t);
      localStorage.setItem("mortero:avisos-oculto", String(Date.now()));
    };
    await page.addInitScript(setup, theme);
    await signIn(page, owner);
    await page.goto("/yo/editar");
    const kinks = page.getByRole("group", { name: "Morbos" });
    await expect(kinks.getByText("Opcional. Lo ve cualquiera que entre a tu perfil.")).toBeVisible();
    await kinks.getByRole("button", { name: "Voyeur", exact: true }).click();
    await kinks.getByRole("button", { name: "Lucha erótica", exact: true }).click();
    await kinks.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`morbos-editar-${theme}.png`) });
    await page.getByRole("button", { name: "Guardar cambios", exact: true }).click();
    await expect(page).toHaveURL(/\/yo$/);
    await expect(page.getByRole("heading", { name: "Morbos", exact: true })).toBeVisible();

    const headers = { Origin: baseURL! };
    const base = { displayName: owner.name, birthdate: "1990-01-01" };
    // Una versión vieja de la web, que no manda los morbos, no los borra
    await expect(await page.request.put("/api/me/profile", { headers, data: base })).toBeOK();
    expect((await (await page.request.get("/api/me")).json()).profile.kinks).toEqual(["Voyeur", "Lucha erótica"]);
    // Y solo valen los de la lista
    expect((await page.request.put("/api/me/profile", { headers, data: { ...base, kinks: ["otra cosa"] } })).status()).toBe(400);

    const context = await browser.newContext({ baseURL, viewport: { width: 375, height: 812 } });
    try {
      const viewer = await context.newPage();
      await viewer.addInitScript(setup, theme);
      await signIn(viewer, other);
      await viewer.getByRole("link", { name: new RegExp(`^${owner.name}(?:,|$)`) }).click();
      await viewer.getByRole("button", { name: "Ver gente con el morbo Voyeur" }).click();
      await expect(viewer.getByRole("button", { name: "Filtros · 1" })).toBeVisible();
      await expect(viewer.getByRole("link", { name: new RegExp(`^${owner.name}(?:,|$)`) })).toBeVisible();
      await viewer.getByRole("button", { name: "Filtros · 1" }).click();
      const sheet = viewer.getByRole("dialog", { name: "Filtros" });
      await expect(sheet.getByRole("button", { name: "Voyeur", exact: true })).toHaveClass(/chip--on/);
      await sheet.getByRole("button", { name: "Voyeur", exact: true }).click();
      await sheet.getByRole("button", { name: "BDSM", exact: true }).click();
      await sheet.getByRole("button", { name: "Aplicar", exact: true }).click();
      await expect(viewer.getByText("Nadie con esos filtros")).toBeVisible();
    } finally {
      await context.close();
    }
  });
}
