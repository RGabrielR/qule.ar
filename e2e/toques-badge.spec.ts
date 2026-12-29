import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 } });

test("un toque nuevo se marca en Mensajes con un punto, en vivo, y se apaga al abrir Toques", async ({ page, browser, baseURL }) => {
  const me = await createAccount(baseURL!, "Rita Recibe");
  const other = await createAccount(baseURL!, "Tomi Toca");
  await signIn(page, me);
  const myId = (await (await page.request.get("/api/me")).json()).user.id as string;
  const sections = page.getByRole("navigation", { name: "Secciones" });
  const messages = sections.getByRole("link", { name: /^Mensajes/ });
  const dot = messages.locator(".badge--dot");
  await expect(dot).toHaveCount(0);

  const otherPage = await browser.newPage({ baseURL });
  try {
    await signIn(otherPage, other);
    await expect(await otherPage.request.post(`/api/users/${myId}/toques`, { data: { kind: "fuego" }, headers: { Origin: baseURL! } })).toBeOK();
  } finally {
    await otherPage.close();
  }

  // El número de abajo es solo de mensajes: los toques van con un punto, y el número en la solapa
  await expect(dot).toHaveAccessibleName("1 toque nuevo");
  await expect(sections.getByRole("link", { name: /^Gente/ }).locator(".badge")).toHaveCount(0);
  await messages.click();
  const tabs = page.getByRole("navigation", { name: "Vistas de Mensajes" });
  await expect(tabs.getByRole("link")).toHaveText(["Chats", "Toques1"]);
  await tabs.getByRole("link", { name: /^Toques/ }).click();
  await expect(page).toHaveURL(/\/toques$/);
  await expect(page.getByRole("link", { name: new RegExp(`^${other.name}: te mandó un toque, Fuego, nuevo`) })).toBeVisible();
  await expect(dot).toHaveCount(0);
  await expect(tabs.getByRole("link", { name: /^Toques/ }).locator(".badge")).toHaveCount(0);
  // Mensajes sigue marcado abajo, y Chats vuelve a la lista
  await expect(messages).toHaveClass(/active/);
  await tabs.getByRole("link", { name: "Chats" }).click();
  await expect(page).toHaveURL(/\/mensajes$/);

  // Los avisos que ya salieron apuntan a /toques
  await page.goto("/toques");
  await expect(page.getByRole("link", { name: new RegExp(`^${other.name}: te mandó un toque`) })).toBeVisible();
});
