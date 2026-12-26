import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

for (const [device, viewport] of [["celular", { width: 375, height: 667 }], ["iPad", { width: 820, height: 1180 }]] as const) {
  for (const theme of ["oscuro", "penumbra"]) {
    test(`ir directo al tilde de los términos los abre y deja entrar (${device}, ${theme})`, async ({ page }, info) => {
      await page.setViewportSize(viewport);
      await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
      await page.goto("/entrar");
      await page.getByRole("tab", { name: "Crear cuenta", exact: true }).click();
      await page.getByRole("textbox", { name: "Nombre", exact: true }).fill("Luz Nueva");
      await page.getByRole("textbox", { name: "Email", exact: true }).fill(`${randomUUID()}@example.test`);
      await page.getByLabel("Contraseña", { exact: true }).fill(randomUUID());
      await page.getByRole("button", { name: "Crear cuenta", exact: true }).click();

      await page.getByLabel(/Fecha de nacimiento/).fill("1990-01-01");
      await page.getByRole("checkbox", { name: /Confirmo que tengo 18/ }).click();
      const enter = page.getByRole("button", { name: "Entrar a qule.ar", exact: true });
      await expect(enter).toBeDisabled();

      // Sin tocar antes "Leer los Términos y condiciones"
      const accept = page.getByRole("checkbox", { name: /Leí los Términos/ });
      await accept.click();
      await expect(accept).toBeChecked();
      await expect(page.getByLabel("Términos y condiciones", { exact: true })).toBeInViewport();
      await expect(accept).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      await page.screenshot({ path: info.outputPath("terminos.png") });

      // Se puede destildar, y sin aceptar no se entra
      await accept.click();
      await expect(enter).toBeDisabled();
      await accept.click();
      await enter.click();
      await expect(page).toHaveURL(/\/empezar$/);
    });
  }
}
