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
  test(`dentro de otra app ofrece abrir en Chrome o copiar el link en vez de Google (${theme})`, async ({ browser, baseURL }) => {
    const open = async (userAgent?: string) => {
      const page = await browser.newPage({ baseURL, userAgent, viewport: { width: 375, height: 812 } });
      // En las pruebas Google está apagado: se hace de cuenta que está prendido
      await page.route("**/api/config", async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...(await response.json()), google: true } });
      });
      await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
      await page.goto("/entrar");
      await expect(page.getByRole("tab", { name: "Entrar" })).toBeVisible();
      return page;
    };
    // Instagram en Android: abrir en Chrome, con la misma dirección
    const instagram = await open("Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36 Instagram 350.0");
    await expect(instagram.getByRole("note")).toContainText("Estás en el navegador de otra app");
    await expect(instagram.getByRole("button", { name: "Seguir con Google" })).toHaveCount(0);
    const chrome = instagram.getByRole("link", { name: "Abrir en Chrome" });
    await expect(chrome).toHaveAttribute("href", /^intent:\/\/[^#]+\/entrar#Intent;scheme=https;package=com\.android\.chrome;/);
    await expect(instagram.getByRole("button", { name: "Probar igual con Google" })).toBeVisible();
    expect(await instagram.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await instagram.screenshot({ path: test.info().outputPath(`instagram-android-${theme}.png`) });
    await instagram.close();
    // Un WebView genérico de Android también cuenta
    const webview = await open("Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0 Mobile Safari/537.36");
    await expect(webview.getByRole("link", { name: "Abrir en Chrome" })).toBeVisible();
    await webview.close();
    // Instagram en iPhone: copiar el link para abrirlo en Safari
    const iphone = await open("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0");
    await expect(iphone.getByRole("note")).toContainText("abrir en Safari");
    await expect(iphone.getByRole("button", { name: "Copiar el link" })).toBeVisible();
    await expect(iphone.getByRole("link", { name: "Abrir en Chrome" })).toHaveCount(0);
    await iphone.close();
    // En un navegador común, el botón de siempre
    const common = await open();
    await expect(common.getByRole("button", { name: "Seguir con Google" })).toBeVisible();
    await expect(common.getByText("Estás en el navegador de otra app")).toHaveCount(0);
    await common.close();
  });
}
