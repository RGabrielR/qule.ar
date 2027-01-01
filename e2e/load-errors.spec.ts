import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createAccount, openProfile, signIn, uniqueName } from "./fixtures";

// Sin service worker: así los cortes de red de la prueba llegan a todos los pedidos
test.use({ viewport: { width: 375, height: 812 }, serviceWorkers: "block" });

/** Sin conexión en vivo, la app no se entera de que volvió la señal: así se prueba el botón solo. */
const blockLive = (page: Page) => page.routeWebSocket((url) => url.pathname === "/socket.io/", (ws) => ws.close());

test("sin señal, un perfil ofrece reintentar y no dice que no está disponible", async ({ page, baseURL }) => {
  const ana = await createAccount(baseURL!, "Ana Perfil");
  const beto = await createAccount(baseURL!, "Beto Perfil");
  await blockLive(page);
  await signIn(page, ana);
  await page.route("**/api/users/*", (route) => route.abort());
  await page.getByRole("link", { name: new RegExp(`^${beto.name}(?:,|$)`) }).click();
  await expect(page.getByText("No se pudo cargar el perfil")).toBeVisible();
  await expect(page.getByText("Este perfil no está disponible")).toHaveCount(0);

  await page.unroute("**/api/users/*");
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByRole("heading", { name: beto.name, exact: true })).toBeVisible();

  // El que de verdad no existe sigue diciendo lo de siempre, sin reintentar
  await page.goto(`/perfil/${randomUUID()}`);
  await expect(page.getByText("Este perfil no está disponible")).toBeVisible();
  await expect(page.getByRole("button", { name: "Reintentar" })).toHaveCount(0);
});

test("sin señal, un grupo avisa y se abre solo cuando vuelve la conexión", async ({ page, context, baseURL }) => {
  const ana = await createAccount(baseURL!, "Ana Grupo");
  await signIn(page, ana);
  const headers = { Origin: baseURL! };
  const name = uniqueName("Grupo sin señal");
  const created = await page.request.post("/api/groups", { data: { name }, headers });
  await expect(created).toBeOK();
  const { id } = await created.json();
  await expect(await page.request.post(`/api/groups/${id}/messages`, { data: { body: Array.from({ length: 60 }, (_, i) => `Renglón ${i + 1}`).join("\n") }, headers })).toBeOK();
  await page.goto("/grupos");
  const link = page.getByRole("link", { name: new RegExp(name) }).first();
  await expect(link).toBeVisible();
  // El chat baja aparte, un momento después de entrar
  await page.waitForFunction(() => performance.getEntriesByType("resource").some((r) => r.name.includes("/GroupChat-")));

  await context.setOffline(true);
  await link.click();
  await expect(page.getByText("No se pudo cargar el grupo")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/grupos/${id}$`));

  // Los mensajes llegan antes que los datos del grupo: igual tiene que abrirse al final
  let messagesLoaded!: () => void;
  const messagesFirst = new Promise<void>((resolve) => { messagesLoaded = resolve; });
  page.on("requestfinished", (request) => { if (request.url().endsWith(`/groups/${id}/messages`)) messagesLoaded(); });
  await page.route(`**/api/groups/${id}`, async (route) => {
    await messagesFirst;
    await page.waitForTimeout(150);
    await route.fallback();
  });
  await context.setOffline(false);
  const log = page.getByRole("log", { name: "Mensajes del grupo" });
  await expect(log.getByText("Renglón 60")).toBeVisible();
  await expect.poll(() => log.evaluate((el) => el.scrollHeight > el.clientHeight + 200 && el.scrollHeight - el.scrollTop - el.clientHeight < 5)).toBe(true);
  await expect(page.getByText("No se pudieron cargar los mensajes")).toHaveCount(0);

  // Un grupo que no existe sigue llevando a la lista
  await page.goto(`/grupos/${randomUUID()}`);
  await expect(page).toHaveURL(/\/grupos$/);
});

test("Gente se recupera sola cuando vuelve la conexión, y también con el botón", async ({ page, context, baseURL }) => {
  const ana = await createAccount(baseURL!, "Ana Gente");
  const beto = await createAccount(baseURL!, "Beto Gente");
  await signIn(page, ana);
  const person = page.getByRole("link", { name: new RegExp(`^${beto.name}(?:,|$)`) });
  const failed = page.getByText("No se pudo cargar Gente");
  const stale = page.getByText("No pudimos actualizar la grilla");

  // Recién cuando la grilla llegó queda guardada
  await page.goto("/cerca");
  await expect(person).toBeVisible();
  await page.goto("/mensajes");
  await expect(page.getByRole("heading", { name: "Mensajes", exact: true })).toBeVisible();
  const openOffline = async () => {
    await context.setOffline(true);
    await page.getByRole("link", { name: "Gente", exact: true }).click();
  };
  // Con lo último que se vio guardado: se ve eso, avisa y al volver la conexión se actualiza
  await openOffline();
  await expect(stale).toBeVisible();
  await expect(failed).toHaveCount(0);
  await context.setOffline(false);
  await expect(person).toBeVisible();
  await expect(stale).toHaveCount(0);

  // Sin nada guardado
  await page.evaluate(() => localStorage.removeItem("mortero:gente"));
  await page.goto("/mensajes");
  await expect(page.getByRole("heading", { name: "Mensajes", exact: true })).toBeVisible();
  await page.evaluate(() => localStorage.removeItem("mortero:gente"));
  await openOffline();
  await expect(failed).toBeVisible();
  await context.setOffline(false);
  await expect(person).toBeVisible();
  await expect(failed).toHaveCount(0);

  await blockLive(page);
  await page.evaluate(() => localStorage.removeItem("mortero:gente"));
  await page.route("**/api/nearby?*", (route) => route.fulfill({ status: 502, body: "" }));
  await page.goto("/cerca");
  await expect(failed).toBeVisible();
  await page.unroute("**/api/nearby?*");
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(person).toBeVisible();
});

test("el error de envío se lee con el color del globo", async ({ page, baseURL }) => {
  const ana = await createAccount(baseURL!, "Ana Envío");
  const beto = await createAccount(baseURL!, "Beto Envío");
  await signIn(page, ana);
  await openProfile(page, beto);
  await page.getByRole("button", { name: "Mandar mensaje" }).click();
  await page.route("**/api/conversations/*/messages", (route) => route.request().method() === "POST" ? route.abort() : route.fallback());
  await page.getByRole("textbox").fill("Hola sin señal");
  await page.getByRole("button", { name: "Mandar", exact: true }).click();
  const bubble = page.locator(".bubble--mine", { hasText: "Hola sin señal" });
  await expect(bubble.getByText("No se pudo enviar.")).toBeVisible();
  const color = (el: Element) => getComputedStyle(el).color;
  const ink = await bubble.evaluate(color);
  await expect(bubble.locator(".send-failure")).toHaveCSS("color", ink);
  const retry = bubble.getByRole("button", { name: "Reintentar" });
  await retry.hover();
  await expect(retry).toHaveCSS("color", ink);
  await expect(retry).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
});

test.describe("en iPhone", () => {
  test.use({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1" });

  test("el cartel de avisos no tapa Mandar mensaje en un perfil", async ({ page, baseURL }) => {
    const ana = await createAccount(baseURL!, "Ana Cartel");
    const beto = await createAccount(baseURL!, "Beto Cartel");
    await signIn(page, ana);
    // Los carteles van de a uno: primero se cierra el de instalar
    await page.locator(".install").getByRole("button", { name: "Ahora no" }).click();
    const banner = page.getByRole("region", { name: "Activar avisos" });
    await expect(banner).toBeVisible();
    await page.getByRole("link", { name: new RegExp(`^${beto.name}(?:,|$)`) }).click();
    await expect(page.getByRole("button", { name: "Mandar mensaje" })).toBeVisible();
    await expect(banner).toHaveCount(0);
    await page.getByRole("button", { name: "Volver", exact: true }).click();
    await expect(banner).toBeVisible();
  });
});
