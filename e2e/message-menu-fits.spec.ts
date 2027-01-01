import { expect, test } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

// Con pocos mensajes la lista no se desliza: lo que el menú deje afuera no se puede alcanzar.
for (const height of [560, 480, 420, 330]) {
  test(`el menú de un mensaje del grupo se alcanza entero (375x${height})`, async ({ page, browser, baseURL }) => {
    await page.setViewportSize({ width: 375, height });
    // El 31/12 y el 1/1 se suman las reacciones de Año Nuevo y el menú es más alto
    await page.clock.setFixedTime(new Date("2027-01-06T15:00:00Z"));
    const owner = await createAccount(baseURL!, "Ana Menú");
    const reader = await createAccount(baseURL!, "Sol Menú");
    const ownerContext = await browser.newContext({ baseURL });
    try {
      await signIn(await ownerContext.newPage(), owner);
      const headers = { Origin: baseURL! };
      const created = await ownerContext.request.post("/api/groups", { data: { name: uniqueName("Menú") }, headers });
      await expect(created).toBeOK();
      const { id } = await created.json();
      await expect(await ownerContext.request.post(`/api/groups/${id}/messages`, { data: { body: "Primer mensaje" }, headers })).toBeOK();
      await signIn(page, reader);
      await expect(await page.request.post(`/api/groups/${id}/requests`, { data: {}, headers })).toBeOK();
      const { items: [pending] } = await (await ownerContext.request.get(`/api/groups/${id}/requests`)).json() as { items: { id: string }[] };
      await expect(await ownerContext.request.post(`/api/groups/${id}/requests/${pending.id}/accept`, { data: {}, headers })).toBeOK();
      await page.goto(`/grupos/${id}`);
      const message = page.locator(".gmsg", { hasText: "Primer mensaje" });
      await message.press("Enter");
      const menu = message.getByRole("menu");
      await expect(menu).toBeVisible();
      // Aunque casi no haya lugar (con el teclado abierto), "Responder" se ve sin tener que deslizar
      await expect(menu.getByRole("menuitem", { name: "Responder" })).toBeInViewport({ ratio: 0.9 });
      for (const item of [menu.getByRole("button").first(), menu.getByRole("menuitem", { name: "Reportar mensaje" })]) {
        await item.scrollIntoViewIfNeeded();
        await expect(item).toBeInViewport({ ratio: 1 });
      }
    } finally {
      await ownerContext.close();
    }
  });
}
