import { expect, test } from "@playwright/test";
import { createAccount, openProfile, signIn } from "./fixtures";

for (const theme of ["oscuro", "penumbra"]) {
  test(`Instagram y X son usuarios opcionales en el perfil (${theme})`, async ({ browser, page, baseURL }) => {
    const owner = await createAccount(baseURL!, "Perfil con redes");
    const visitor = await createAccount(baseURL!, "Visita");
    await page.addInitScript((theme) => localStorage.setItem("mortero:tema", theme), theme);
    await signIn(page, owner);
    await page.goto("/yo/editar");

    for (const key of ["instagramUsername", "xUsername"]) {
      const response = await page.request.put("/api/me/profile", {
        headers: { Origin: baseURL! },
        data: { displayName: owner.name, [key]: "https://ejemplo.invalid/perfil" },
      });
      expect(response.status()).toBe(400);
    }

    const instagram = "@miperfil." + "a".repeat(21);
    await page.getByLabel("Usuario de Instagram").fill(instagram);
    await page.getByLabel("Usuario de X", { exact: true }).fill("mi_perfil");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(page.getByText(instagram, { exact: true })).toBeVisible();
    await expect(page.getByText("@mi_perfil", { exact: true })).toBeVisible();
    // El link lo arma la app: siempre lleva a la red, en otra pestaña
    await expect(page.getByRole("link", { name: "@mi_perfil" })).toHaveAttribute("href", "https://x.com/mi_perfil");
    await expect(page.getByRole("link", { name: "@mi_perfil" })).toHaveAttribute("rel", "noopener noreferrer");

    const other = await browser.newPage({ baseURL });
    try {
      await signIn(other, visitor);
      await openProfile(other, owner);
      await expect(other.getByText(instagram, { exact: true })).toBeVisible();
      await expect(other.getByText("@mi_perfil", { exact: true })).toBeVisible();
      // Quien visita ve los mismos links, armados por la app hacia cada red
      await expect(other.getByRole("link", { name: "@mi_perfil" })).toHaveAttribute("href", "https://x.com/mi_perfil");
      await expect(other.getByRole("link", { name: instagram })).toHaveAttribute("href", `https://www.instagram.com/${instagram.slice(1)}/`);

      await page.goto("/yo/editar");
      await page.getByLabel("Usuario de X", { exact: true }).clear();
      await page.getByRole("button", { name: "Guardar cambios" }).click();
      await expect(page).toHaveURL(/\/yo$/);
      await other.reload();
      await expect(other.getByText(instagram, { exact: true })).toBeVisible();
      await expect(other.getByText("@mi_perfil", { exact: true })).toHaveCount(0);
    } finally {
      await other.close();
    }
  });
}
