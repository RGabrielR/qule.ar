import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 } });

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const CASES = [
  ["Safari de iOS 26 en adelante", `${IPHONE} Version/26.0 Mobile/15E148 Safari/604.1`, "Tocá el menú al lado de la dirección, Compartir, Ver más y Agregar a inicio."],
  ["Safari anterior", `${IPHONE} Version/18.5 Mobile/15E148 Safari/604.1`, "Tocá Compartir y Agregar a inicio."],
  ["Chrome de iPhone", `${IPHONE} CriOS/140.0.7339.39 Mobile/15E148 Safari/604.1`, "Tocá Compartir y Agregar a inicio."],
] as const;

for (const [label, userAgent, steps] of CASES) {
  test.describe(label, () => {
    test.use({ userAgent });
    // En iPhone, el navegador recién tiene avisos con la app instalada; el Chromium de las pruebas los tiene siempre
    test.beforeEach(({ page }) => page.addInitScript(() => { delete (window as { PushManager?: unknown }).PushManager; }));
    test("explica cómo instalarla, con un solo cartel", async ({ page, baseURL }) => {
      await signIn(page, await createAccount(baseURL!, "Ana Instala"));
      const banner = page.locator(".install");
      await expect(banner).toContainText(steps);
      await expect(banner).toContainText("La primera vez te va a pedir que entres de nuevo.");
      await expect(banner.getByRole("button", { name: "Instalar" })).toHaveCount(0);
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("region", { name: "Activar avisos" })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

      await banner.getByRole("button", { name: "Ahora no" }).click();
      await page.reload();
      await expect(page.getByRole("button", { name: /^Filtros/ })).toBeVisible();
      await expect(banner).toHaveCount(0);
      // Un mes después se vuelve a ofrecer
      await page.evaluate(() => localStorage.setItem("mortero:instalar-oculto", String(Date.now() - 31 * 86_400_000)));
      await page.reload();
      await expect(banner).toBeVisible();
    });
  });
}

test.describe("navegador de Instagram", () => {
  test.use({ userAgent: `${IPHONE} Mobile/15E148 Instagram 400.0.0.0` });
  test("no pide instalarla ahí: explica cómo salir", async ({ page, baseURL }) => {
    await signIn(page, await createAccount(baseURL!, "Ana Instagram"));
    await expect(page.getByRole("region", { name: "Activar avisos" })).toContainText("Abrí qule.ar en Chrome o Safari");
    await expect(page.locator(".install")).toHaveCount(0);
  });
});
