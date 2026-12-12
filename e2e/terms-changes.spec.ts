import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });

for (const theme of ["oscuro", "penumbra"]) {
  test(`el cartel de términos nuevos muestra qué cambió antes de aceptar (${theme}, 375 px)`, async ({ page, baseURL }) => {
    const account = await createAccount(baseURL!, "Lee Términos");
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    // La cuenta ya aceptó la versión vigente al crearse: se simula que había aceptado una anterior.
    let accepted = false;
    await page.route(/\/api\/me(\?|$)/, async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      if (body.profile && !accepted) body.profile.termsVersion = "2026-12-01";
      await route.fulfill({ response: res, json: body });
    });
    await signIn(page, account);

    // El aviso de notificaciones flota en el mismo lugar: se cierra para ver el de términos.
    await page.getByRole("region", { name: "Activar avisos" }).getByRole("button", { name: "Ahora no" }).click();
    const banner = page.getByRole("region", { name: "Términos y privacidad" });
    await expect(banner.getByText("Actualizamos los términos")).toBeVisible();
    await banner.getByText("Ver qué cambió").click();
    await expect(banner.getByRole("listitem").first()).toBeVisible();
    await expect(banner.getByText("privacidad@qule.ar")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    // El resumen entra en la pantalla y el botón para aceptar sigue a mano.
    const box = await banner.boundingBox();
    expect(box!.y).toBeGreaterThanOrEqual(0);
    await expect(banner.getByRole("button", { name: "Leí y acepto" })).toBeInViewport();

    accepted = true;
    await banner.getByRole("button", { name: "Leí y acepto" }).click();
    await expect(banner).toBeHidden();
  });
}
