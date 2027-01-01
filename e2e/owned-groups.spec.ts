import { expect, test } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

// Qué grupos aparecen lo prueba el API (apps/api/src/owned-groups.test.ts): acá, el recorrido en pantalla.
test.use({ viewport: { width: 375, height: 812 }, serviceWorkers: "block" });

for (const theme of ["oscuro", "penumbra"] as const) {
  test(`elegir mostrar mis grupos y verlos en el perfil (${theme})`, async ({ page, browser, baseURL }, info) => {
    const setup = (mode: string) => {
      localStorage.setItem("mortero:tema", mode);
      localStorage.setItem("mortero:avisos-oculto", String(Date.now()));
    };
    await page.addInitScript(setup, theme);
    const owner = await createAccount(baseURL!, "Dueña");
    await signIn(page, owner);
    const headers = { Origin: baseURL! };
    const name = uniqueName("Un nombre de grupo muy largo para el celu");
    for (const data of [{ name }, { name: uniqueName("Juegos de mesa") }]) {
      await expect(await page.request.post("/api/groups", { headers, data })).toBeOK();
    }
    const { user } = await (await page.request.get("/api/me")).json();

    const context = await browser.newContext({ baseURL, viewport: { width: 375, height: 812 }, serviceWorkers: "block" });
    try {
      const guest = await context.newPage();
      await guest.addInitScript(setup, theme);
      await signIn(guest, await createAccount(baseURL!, "Visita"));
      await guest.goto(`/perfil/${user.id}`);
      await expect(guest.getByRole("heading", { name: owner.name })).toBeVisible();
      await expect(guest.getByRole("button", { name: "Reportar" })).toBeVisible();
      await expect(guest.getByRole("heading", { name: "Sus grupos" })).toHaveCount(0);

      await page.goto("/yo/configuracion");
      const option = page.getByRole("checkbox", { name: /Mostrar mis grupos en mi perfil/ });
      await expect(option).not.toBeChecked();
      await option.click();
      await expect(option).toBeChecked();
      await option.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("opcion.png"), animations: "disabled" });

      await guest.reload();
      const list = guest.getByRole("region", { name: "Sus grupos" });
      await expect(list.getByRole("link")).toHaveCount(2);
      // Un nombre largo se corta: no empuja la pantalla para el costado
      expect(await list.getByRole("link").evaluateAll((links) => links.every((el) => el.getBoundingClientRect().right <= innerWidth))).toBe(true);
      await list.scrollIntoViewIfNeeded();
      await guest.screenshot({ path: info.outputPath("perfil.png"), animations: "disabled" });
      await list.getByRole("link", { name }).click();
      await expect(guest.getByRole("button", { name: "Pedir ingreso", exact: true })).toBeVisible();
      await guest.getByRole("button", { name: "Volver a Grupos" }).or(guest.getByRole("button", { name: "Volver" })).first().click();
      await expect(guest).toHaveURL(new RegExp(`/perfil/${user.id}$`));
    } finally {
      await context.close();
    }
  });
}
