import { expect, test } from "@playwright/test";
import { createAccount, openProfile, signIn, uniqueName } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 } });

test("los reportes urgentes piden menos texto", async ({ page, baseURL }) => {
  const target = await createAccount(baseURL!, "Tina Reportada");
  await signIn(page, await createAccount(baseURL!, "Rita Reporta"));
  await openProfile(page, target);
  await page.getByRole("button", { name: "Reportar", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const send = dialog.getByRole("button", { name: "Reportar", exact: true });
  await dialog.getByRole("textbox").fill("Me amenazó por el chat");
  await dialog.getByRole("button", { name: "Molesta o insiste" }).click();
  await expect(send).toBeDisabled();
  await dialog.getByRole("button", { name: "Agresiones o amenazas" }).click();
  await expect(send).toBeEnabled();
});

test("Editar grupo cuenta cuándo se habilitan las fotos en el chat", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Gala Grupo"));
  const created = await page.request.post("/api/groups", { headers: { Origin: baseURL! }, data: { name: uniqueName("Fotos del grupo") } });
  const { id } = await created.json();
  let photoPilot = false;
  await page.route(`**/api/groups/${id}`, async (route) => {
    const info = await (await route.fetch()).json();
    await route.fulfill({ json: { ...info, photoAuto: true, photoPilot } });
  });
  await page.goto(`/grupos/${id}/editar`);
  await expect(page.getByText("Se habilitan solas cuando el grupo llega a 50 integrantes y 15 días, o 100 integrantes y 7 días.")).toBeVisible();
  photoPilot = true;
  await page.reload();
  await expect(page.getByText("Están habilitadas. Podés pausarlas cuando quieras desde el menú del chat.")).toBeVisible();
});
