import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

test("con un perfil no disponible la charla se lee, pero no se puede escribir", async ({ page, browser, baseURL }) => {
  const me = await createAccount(baseURL!, "Ana Lee");
  const other = await createAccount(baseURL!, "Beto Ausente");
  const headers = { Origin: baseURL! };
  const theirs = await browser.newPage({ baseURL });
  await signIn(theirs, other);
  const otherId = (await (await theirs.request.get("/api/me")).json()).user.id as string;
  await signIn(page, me);
  const opened = await page.request.post("/api/conversations", { data: { userId: otherId }, headers });
  await expect(opened).toBeOK();
  const { id } = await opened.json();
  await expect(await theirs.request.post(`/api/conversations/${id}/messages`, { data: { body: "Nos vemos el sábado" }, headers })).toBeOK();
  await theirs.close();

  // Que el servidor lo marque y rechace los mensajes se prueba en apps/api/src/unavailable-chat.test.ts
  await page.route((url) => url.pathname === `/api/conversations/${id}`, async (route) => {
    await route.fulfill({ json: { ...(await (await route.fetch()).json()), unavailable: true } });
  });
  await page.goto(`/mensajes/${id}`);
  await expect(page.getByText("Este perfil no está disponible.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Mensaje", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Mandar foto" })).toHaveCount(0);

  const bubble = page.locator(".bubble").filter({ hasText: "Nos vemos el sábado" });
  await bubble.press("Shift+F10");
  await expect(page.getByRole("menuitem", { name: "Copiar" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Responder" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Se puede seguir reportando y bloqueando
  await page.getByRole("button", { name: "Opciones del chat" }).click();
  await expect(page.getByRole("menuitem", { name: "Reportar" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Bloquear" })).toBeVisible();
});
