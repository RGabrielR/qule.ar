import { expect, test } from "@playwright/test";

// Al volver de Google con un mail que ya tiene cuenta con contraseña sin confirmar, Better Auth trae a /entrar con
// ?error=account_not_linked (errorCallbackURL en pages/Login.tsx)
test("explica qué hacer cuando Google no se puede unir a la cuenta", async ({ page }) => {
  await page.goto("/entrar?error=account_not_linked");
  const notice = page.getByRole("alert");
  await expect(notice).toContainText("Ya tenés una cuenta con ese mail");
  await expect(notice).toContainText("confirmá el mail: si no te lo pedimos al entrar, tocá Yo");
  // El código sale de la dirección para que no vuelva a aparecer al recargar
  await expect(page).toHaveURL(/\/entrar$/);
  await expect(page.getByRole("tab", { name: "Entrar" })).toHaveAttribute("aria-selected", "true");
});

test("otro error de Google muestra un aviso genérico y cancelar no muestra nada", async ({ page }) => {
  await page.goto("/entrar?error=invalid_code");
  await expect(page.getByRole("alert")).toHaveText("No se pudo entrar con Google. Probá de nuevo.");
  await page.goto("/entrar?error=access_denied");
  await expect(page.getByRole("tab", { name: "Entrar" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("si el intento con Google ya se usó o venció, se avisa en Entrar", async ({ page }) => {
  // Que el server mande acá se prueba en apps/api/src/google-login-log.test.ts
  await page.goto("/entrar?error=state_mismatch");
  await expect(page.getByRole("alert")).toContainText("Probá de nuevo y terminá en este mismo navegador");
});

test("si antes cerró el aviso para confirmar el mail, vuelve a aparecer", async ({ page }) => {
  await page.goto("/entrar");
  await page.evaluate(() => localStorage.setItem("qule:aviso-confirmar-mail", "1"));
  await page.goto("/entrar?error=account_not_linked");
  await expect(page.getByRole("alert")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("qule:aviso-confirmar-mail"))).toBeNull();
});

for (const theme of ["oscuro", "penumbra"]) {
  test(`dentro de Instagram avisa que Google puede no andar; en un navegador común, no (${theme})`, async ({ browser, baseURL }) => {
    const open = async (userAgent?: string) => {
      const page = await browser.newPage({ baseURL, userAgent, viewport: { width: 375, height: 812 } });
      // En las pruebas Google está apagado: se hace de cuenta que está prendido
      await page.route("**/api/config", async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...(await response.json()), google: true } });
      });
      await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
      await page.goto("/entrar");
      await expect(page.getByRole("button", { name: "Seguir con Google" })).toBeVisible();
      return page;
    };
    const inside = await open("Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36 Instagram 350.0");
    await expect(inside.getByRole("note")).toContainText("Estás en el navegador de otra app");
    expect(await inside.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await inside.close();
    const common = await open();
    await expect(common.getByText("Estás en el navegador de otra app")).toHaveCount(0);
    await common.close();
  });
}
