import { expect, test } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 } });

test("el perfil muestra los grupos en común y se entra con un toque", async ({ page, browser, baseURL }) => {
  const headers = { Origin: baseURL! };
  const owner = await createAccount(baseURL!, "Dueña Común");
  const member = await createAccount(baseURL!, "Socia Común");
  await signIn(page, owner);
  const name = uniqueName("Lectura en común con un nombre largo para el celu");
  const created = await page.request.post("/api/groups", { headers, data: { name } });
  await expect(created).toBeOK();
  const { id } = await created.json();

  const other = await browser.newContext({ baseURL });
  try {
    const memberPage = await other.newPage();
    await signIn(memberPage, member);
    const { user } = await (await memberPage.request.get("/api/me")).json();
    await page.goto(`/perfil/${user.id}`);
    await expect(page.getByRole("heading", { name: member.name })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Un grupo en común" })).toHaveCount(0);

    await expect(await memberPage.request.post(`/api/groups/${id}/requests`, { headers, data: {} })).toBeOK();
    const { items } = await (await page.request.get(`/api/groups/${id}/requests`)).json();
    await expect(await page.request.post(`/api/groups/${id}/requests/${items[0].id}/accept`, { headers })).toBeOK();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Un grupo en común" })).toBeVisible();
    // Un nombre largo se corta: no empuja la pantalla para el costado
    expect(await page.locator(".common-groups__item").evaluate((el) => el.getBoundingClientRect().right <= innerWidth)).toBe(true);
    await page.getByRole("link", { name }).click();
    await expect(page).toHaveURL(new RegExp(`/grupos/${id}$`));
  } finally {
    await other.close();
  }
});
