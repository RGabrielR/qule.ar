import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

// El aviso del Día Mundial del VIH sale solo el 1/12/2026 en hora de Argentina (UTC-3)
const notice = (page: import("@playwright/test").Page) => page.getByRole("region", { name: "Hoy es el Día Mundial del VIH" });

test("El aviso del Día del VIH aparece el 1/12 y al cerrarlo no vuelve", async ({ page, baseURL }) => {
  await page.clock.setFixedTime(new Date("2026-12-01T03:00:00Z")); // 00:00 en Buenos Aires
  await signIn(page, await createAccount(baseURL!, "Andrea VIH"));

  await expect(notice(page)).toBeVisible();
  const info = notice(page).getByRole("link", { name: "Más información" });
  await expect(info).toHaveAttribute("href", "https://www.argentina.gob.ar/salud/vih-sida");
  await expect(info).toHaveAttribute("target", "_blank");
  await expect(info).toHaveAttribute("rel", "noopener noreferrer");

  await notice(page).getByRole("button", { name: "Cerrar" }).click();
  await expect(notice(page)).toBeHidden();
  await page.reload();
  await expect(page.getByRole("button", { name: /^Filtros/ })).toBeVisible();
  await expect(notice(page)).toBeHidden();
});

for (const [when, time] of [
  ["la noche del 30/11 en Argentina", "2026-12-01T02:59:00Z"],
  ["el 2/12", "2026-12-02T03:00:00Z"],
]) {
  test(`El aviso del Día del VIH no aparece ${when}`, async ({ page, baseURL }) => {
    await page.clock.setFixedTime(new Date(time));
    await signIn(page, await createAccount(baseURL!, "Andrea VIH"));
    await expect(page.getByRole("button", { name: /^Filtros/ })).toBeVisible();
    await expect(notice(page)).toBeHidden();
  });
}
