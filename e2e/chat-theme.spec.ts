import { expect, test, type Page } from "@playwright/test";
import { createAccount, logIn, uniqueName } from "./fixtures";

// Fuera de las fiestas, para que no se mezclen sus colores
const JULY = new Date("2027-07-15T15:00:00Z");
const sheet = (page: Page) => page.getByRole("dialog", { name: "Tema del chat" });
const falling = (page: Page) => page.locator(".chat > .page__body > .falling-stars");
const bg = (page: Page) => page.locator(".chat").evaluate((el) => getComputedStyle(el).getPropertyValue("--bg").trim());

async function myId(page: Page) {
  return (await (await page.request.get("/api/me")).json()).user.id as string;
}

async function openTheme(page: Page, menu: string) {
  await page.getByRole("button", { name: menu }).click();
  await page.getByText("Cambiar tema", { exact: true }).click();
  await expect(sheet(page)).toBeVisible();
}

for (const theme of ["oscuro", "penumbra"]) {
  test(`El tema de un chat privado queda en el dispositivo y lo ve solo quien lo eligió (${theme}, 375 px)`, async ({ page, browser, baseURL }) => {
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    await page.clock.setFixedTime(JULY);
    const headers = { Origin: baseURL! };
    const guestContext = await browser.newContext({ baseURL });
    try {
      const guest = await guestContext.newPage();
      await logIn(guest, await createAccount(baseURL!, "Beto Tema"));
      await logIn(page, await createAccount(baseURL!, "Ana Tema"));
      const mine = await (await page.request.post("/api/conversations", { data: { userId: await myId(guest) }, headers })).json();
      await expect(await page.request.post(`/api/conversations/${mine.id}/messages`, { data: { body: "¿Unos mates a la tarde?" }, headers })).toBeOK();
      await expect(await guest.request.post(`/api/conversations/${mine.id}/messages`, { data: { body: "Dale, llevo bizcochitos" }, headers })).toBeOK();
      await page.goto(`/mensajes/${mine.id}`);
      await expect(page.getByText("Dale, llevo bizcochitos")).toBeVisible();
      const classic = await bg(page);

      // Nada de esto pasa por el servidor (avisar que se leyó el chat no tiene que ver)
      const writes: string[] = [];
      page.on("request", (r) => {
        const { pathname } = new URL(r.url());
        if (r.method() !== "GET" && !pathname.startsWith("/socket.io/") && !pathname.endsWith("/read")) writes.push(pathname);
      });
      await openTheme(page, "Opciones del chat");
      await sheet(page).getByRole("button", { name: "Mar", exact: true }).click();
      for (const name of ["Corazón", "Fuego"]) await sheet(page).getByRole("button", { name, exact: true }).click();
      // La muestra cambia; el chat, recién al guardar
      await expect(sheet(page).locator(".chat-theme__preview .falling-icon").first()).toBeAttached();
      await expect(falling(page)).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
      await page.screenshot({ path: test.info().outputPath(`hoja-${theme}.png`) });
      await sheet(page).getByRole("button", { name: "Guardar" }).click();
      await expect(sheet(page)).toHaveCount(0);
      await expect(falling(page).locator("img")).toHaveCount(14);
      expect(await bg(page)).not.toBe(classic);
      expect(writes).toEqual([]);

      await page.reload();
      await expect(falling(page).locator("img")).toHaveCount(14);
      await expect(page.getByText("Dale, llevo bizcochitos")).toBeVisible();
      await page.screenshot({ path: test.info().outputPath(`chat-${theme}.png`) });
      await guest.goto(`/mensajes/${mine.id}`);
      await expect(guest.getByText("¿Unos mates a la tarde?")).toBeVisible();
      await expect(falling(guest)).toHaveCount(0);

      // Cancelar no toca nada, y Clásico sin nada que caiga lo saca
      await openTheme(page, "Opciones del chat");
      await sheet(page).getByRole("button", { name: "Rosa", exact: true }).click();
      await sheet(page).getByRole("button", { name: "Cancelar" }).click();
      // Mientras baja, la hoja ya no cuenta para getByRole: se espera a que se vaya del todo
      await expect(page.locator(".sheet-backdrop")).toHaveCount(0);
      await expect(page.locator(".chat.chat-color-mar")).toBeVisible();
      await openTheme(page, "Opciones del chat");
      await sheet(page).getByRole("button", { name: "Clásico", exact: true }).click();
      for (const name of ["Corazón", "Fuego"]) await sheet(page).getByRole("button", { name, exact: true }).click();
      await sheet(page).getByRole("button", { name: "Guardar" }).click();
      await expect(falling(page)).toHaveCount(0);
      expect(await bg(page)).toBe(classic);
      expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("qule:tema-chat:")))).toEqual([]);
    } finally {
      await guestContext.close();
    }
  });
}

test("El tema de un grupo lo cambia quien lo administra y lo ven todos, en vivo", async ({ page, browser, baseURL }) => {
  await page.clock.setFixedTime(JULY);
  const headers = { Origin: baseURL! };
  const guestContext = await browser.newContext({ baseURL, viewport: { width: 375, height: 812 } });
  try {
    const guest = await guestContext.newPage();
    await guest.clock.setFixedTime(JULY);
    await logIn(guest, await createAccount(baseURL!, "Beto Tema"));
    await logIn(page, await createAccount(baseURL!, "Ana Tema"));
    const { id } = await (await page.request.post("/api/groups", { data: { name: uniqueName("Materos") }, headers })).json();
    await expect(await guest.request.post(`/api/groups/${id}/requests`, { data: {}, headers })).toBeOK();
    const { items } = await (await page.request.get(`/api/groups/${id}/requests`)).json();
    await expect(await page.request.post(`/api/groups/${id}/requests/${items[0].id}/accept`, { headers })).toBeOK();
    await expect(await page.request.post(`/api/groups/${id}/messages`, { data: { body: "¿Quién pone la pava hoy?" }, headers })).toBeOK();

    await guest.goto(`/grupos/${id}`);
    await expect(guest.getByText("¿Quién pone la pava hoy?")).toBeVisible();
    await guest.getByRole("button", { name: /^Opciones del grupo/ }).click();
    await expect(guest.getByText("Compartir grupo")).toBeVisible();
    await expect(guest.getByText("Cambiar tema")).toHaveCount(0);
    await guest.keyboard.press("Escape");

    await page.goto(`/grupos/${id}`);
    await openTheme(page, "Opciones del grupo");
    await expect(sheet(page)).toContainText("Lo ven todos los que están en el grupo.");
    await sheet(page).getByRole("button", { name: "Noche", exact: true }).click();
    const options = ["Estrellitas", "Hola", "Fuego", "Rayo", "Corazón"];
    for (const name of options) await sheet(page).getByRole("button", { name, exact: true }).click();
    await expect(sheet(page).getByRole("button", { name: "Jaja", exact: true })).toBeDisabled();
    await sheet(page).getByRole("button", { name: "Guardar" }).click();

    for (const screen of [page, guest]) {
      await expect(screen.locator(".chat.chat-color-noche")).toBeVisible();
      await expect(falling(screen).locator("i")).toHaveCount(14);
      await expect(falling(screen).locator("img")).toHaveCount(11);
    }
    await guest.reload();
    await expect(falling(guest)).toBeAttached();
    await guest.screenshot({ path: test.info().outputPath("grupo.png") });

    // El menú de un mensaje sigue quedando por encima de lo que cae y se puede usar
    const message = guest.locator(".gmsg", { hasText: "¿Quién pone la pava hoy?" });
    await message.press("Enter");
    await message.getByRole("button", { name: "Fuego", exact: true }).click();
    await expect(message.getByRole("button", { name: "Fuego: 1, la tuya" })).toBeVisible();
  } finally {
    await guestContext.close();
  }
});
