import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 } });

test("un toque nuevo se marca en Gente, en vivo, y se apaga al abrir Toques", async ({ page, browser, baseURL }) => {
  const me = await createAccount(baseURL!, "Rita Recibe");
  const other = await createAccount(baseURL!, "Tomi Toca");
  await signIn(page, me);
  const myId = (await (await page.request.get("/api/me")).json()).user.id as string;
  const people = page.getByRole("navigation", { name: "Secciones" }).getByRole("link", { name: /^Gente/ });
  await expect(people).toHaveAccessibleName("Gente");

  const otherPage = await browser.newPage({ baseURL });
  try {
    await signIn(otherPage, other);
    await expect(await otherPage.request.post(`/api/users/${myId}/toques`, { data: { kind: "fuego" }, headers: { Origin: baseURL! } })).toBeOK();
  } finally {
    await otherPage.close();
  }

  await expect(people).toHaveAccessibleName("Gente 1 toque nuevo");
  await page.getByRole("navigation", { name: "Vistas de Gente" }).getByRole("link", { name: /^Toques/ }).click();
  await expect(page).toHaveURL(/\/cerca\/toques$/);
  await expect(page.getByRole("link", { name: new RegExp(other.name) })).toBeVisible();
  await expect(people).toHaveAccessibleName("Gente");
});

test("con Toques abierta, uno nuevo aparece solo, con su puntito, y el número se apaga en los dos dispositivos", async ({ page, browser, baseURL }) => {
  const me = await createAccount(baseURL!, "Rita Recibe");
  const [tomi, juan] = [await createAccount(baseURL!, "Tomi Toca"), await createAccount(baseURL!, "Juan Toca")];
  await signIn(page, me);
  const myId = (await (await page.request.get("/api/me")).json()).user.id as string;
  const send = async (who: typeof tomi) => {
    const context = await browser.newContext({ baseURL });
    try {
      const p = await context.newPage();
      await signIn(p, who);
      await expect(await p.request.post(`/api/users/${myId}/toques`, { data: { kind: "fuego" }, headers: { Origin: baseURL! } })).toBeOK();
    } finally {
      await context.close();
    }
  };
  const people = (p: typeof page) => p.getByRole("navigation", { name: "Secciones" }).getByRole("link", { name: /^Gente/ });
  const other = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 } });
  try {
    const computer = await other.newPage();
    await signIn(computer, me);
    await send(tomi);
    await expect(people(computer)).toHaveAccessibleName("Gente 1 toque nuevo");

    await page.goto("/cerca/toques");
    await expect(page.getByRole("link", { name: `${tomi.name}, toque nuevo` })).toBeVisible();
    await expect(people(computer)).toHaveAccessibleName("Gente");

    await send(juan);
    await expect(page.getByRole("link", { name: `${juan.name}, toque nuevo` })).toBeVisible();
    await expect(page.getByRole("link", { name: `${tomi.name}, toque nuevo` })).toBeVisible();
    await expect(people(page)).toHaveAccessibleName("Gente");
    await expect(people(computer)).toHaveAccessibleName("Gente");
    await page.screenshot({ path: test.info().outputPath("toques.png") });

    // Al volver a entrar ya no son nuevos
    await page.reload();
    await expect(page.getByRole("link", { name: juan.name, exact: true })).toBeVisible();
    await expect(page.locator(".tile__reaction--new")).toHaveCount(0);
  } finally {
    await other.close();
  }
});
