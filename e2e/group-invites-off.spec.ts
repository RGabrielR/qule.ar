import { expect, test } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 } });

test("quien apaga las invitaciones a grupos no aparece para invitar, pero puede pedir entrar", async ({ page, browser, baseURL }) => {
  const account = await createAccount(baseURL!, "Sin invitaciones");
  await signIn(page, account);
  const { user } = await (await page.request.get("/api/me")).json();
  const headers = { Origin: baseURL! };
  const other = await browser.newContext({ baseURL, viewport: { width: 375, height: 812 } });
  try {
    const owner = await other.newPage();
    await signIn(owner, await createAccount(baseURL!, "Arma Grupos"));
    const created = await owner.request.post("/api/groups", { headers, data: { name: uniqueName("Grupo de prueba") } });
    await expect(created).toBeOK();
    const { id } = await created.json();
    const found = async () => (await (await owner.request.get(`/api/groups/${id}/invite-candidates?q=${encodeURIComponent(account.name)}`)).json()).people.length;
    expect(await found()).toBe(1);

    await page.goto("/yo/configuracion");
    const option = page.getByRole("checkbox", { name: /Recibir invitaciones a grupos/ });
    await expect(option).toBeChecked();
    await option.click();
    await expect(option).not.toBeChecked();
    await expect.poll(found).toBe(0);
    await option.scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath("configuracion.png") });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);

    const invite = () => owner.request.post(`/api/groups/${id}/invites`, { headers, data: { userId: user.id } });
    const refused = await invite();
    expect(refused.status()).toBe(403);
    expect((await refused.json()).error).toBe("Eligió no recibir invitaciones a grupos");
    await owner.goto(`/perfil/${user.id}`);
    await expect(owner.getByRole("heading", { name: account.name })).toBeVisible();
    await expect(owner.getByRole("button", { name: "Invitar a un grupo" })).toHaveCount(0);

    // Si pide entrar, se la puede aceptar igual
    await expect(await page.request.post(`/api/groups/${id}/requests`, { headers, data: {} })).toBeOK();
    expect(await (await invite()).json()).toEqual({ joined: true });
  } finally {
    await other.close();
  }
});
