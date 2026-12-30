import { expect, test } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 } });

test("al volver a un grupo, lo último que se vio aparece enseguida mientras llega lo nuevo", async ({ page, baseURL }) => {
  const owner = await createAccount(baseURL!, "Ana Memoria");
  await signIn(page, owner);
  const headers = { Origin: baseURL! };
  const name = uniqueName("Paseos con memoria");
  const created = await page.request.post("/api/groups", { data: { name }, headers });
  await expect(created).toBeOK();
  const { id } = await created.json();
  await expect(await page.request.post(`/api/groups/${id}/messages`, { data: { body: "Primer mensaje guardado" }, headers })).toBeOK();

  await page.goto(`/grupos/${id}`);
  const log = page.getByRole("log", { name: "Mensajes del grupo" });
  await expect(log.getByText("Primer mensaje guardado")).toBeVisible();

  // Volver a Grupos sin recargar la app y frenar las respuestas del servidor
  await page.getByRole("button", { name: "Volver a Grupos" }).click();
  await expect(page).toHaveURL(/\/grupos$/);
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(`**/api/groups/${id}**`, async (route) => {
    await held;
    await route.continue();
  });

  await page.getByRole("link", { name: new RegExp(name) }).first().click();
  await expect(log.getByText("Primer mensaje guardado")).toBeVisible();
  release();
});
