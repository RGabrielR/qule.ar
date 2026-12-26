import { expect, test } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

// Quién puede entrar directo lo prueba el API (apps/api/src/open-groups.test.ts): acá, el recorrido en pantalla.
test.use({ viewport: { width: 375, height: 812 }, serviceWorkers: "block" });

for (const theme of ["oscuro", "penumbra"] as const) {
  test(`crear un grupo abierto, entrar sin esperar y cerrarlo al editar (${theme})`, async ({ page, browser, baseURL }, info) => {
    const setup = (mode: string) => {
      localStorage.setItem("mortero:tema", mode);
      localStorage.setItem("mortero:avisos-oculto", String(Date.now()));
    };
    await page.addInitScript(setup, theme);
    await signIn(page, await createAccount(baseURL!, "Dueña"));
    const name = uniqueName("Grupo abierto");

    await page.goto("/grupos");
    await page.getByRole("button", { name: "Crear", exact: true }).click();
    const create = page.getByRole("dialog", { name: "Crear un grupo" });
    await create.getByRole("textbox", { name: "Nombre" }).fill(name);
    const toggle = create.getByRole("switch", { name: "Grupo abierto" });
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await expect(create.getByText(/Cualquiera entra sin esperar aprobación/)).toBeVisible();
    await page.screenshot({ path: info.outputPath("crear.png"), animations: "disabled" });
    await create.getByRole("button", { name: "Crear grupo", exact: true }).click();
    await expect(page).toHaveURL(/\/grupos\/[^/?]+$/);
    const groupPath = new URL(page.url()).pathname;

    const context = await browser.newContext({ baseURL, viewport: { width: 375, height: 812 }, serviceWorkers: "block" });
    try {
      const guest = await context.newPage();
      await guest.addInitScript(setup, theme);
      await signIn(guest, await createAccount(baseURL!, "Invitada"));
      await guest.goto(groupPath);
      await expect(guest.getByText("Es un grupo abierto: entrás sin esperar.")).toBeVisible();
      await guest.screenshot({ path: info.outputPath("entrar.png"), animations: "disabled" });
      await guest.getByRole("button", { name: "Entrar", exact: true }).click();
      await expect(guest.getByRole("button", { name: "Opciones del grupo" })).toBeVisible();
      await guest.goto(`${groupPath}/info`);
      await expect(guest.getByText("Grupo abierto: cualquiera entra sin esperar aprobación.")).toBeVisible();
      await guest.getByRole("button", { name: "Salir del grupo" }).click();
      await expect(guest.getByText(/podés volver cuando quieras/)).toBeVisible();
      await guest.getByRole("button", { name: "Salir", exact: true }).click();
      await expect(guest).toHaveURL(/\/grupos$/);

      await page.goto(`${groupPath}/editar`);
      const edit = page.getByRole("switch", { name: "Grupo abierto" });
      await expect(edit).toHaveAttribute("aria-checked", "true");
      await edit.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("editar.png"), animations: "disabled" });
      await edit.click();
      await page.getByRole("button", { name: "Guardar cambios" }).click();
      await expect(page.getByRole("button", { name: "Guardado", exact: true })).toBeVisible();
      await page.reload();
      await expect(edit).toHaveAttribute("aria-checked", "false");

      await guest.goto(groupPath);
      await expect(guest.getByRole("button", { name: "Pedir ingreso", exact: true })).toBeVisible();
    } finally {
      await context.close();
    }
  });
}
