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

test("Toques: si falla la carga se puede reintentar, y tirar para actualizar trae los toques nuevos", async ({ page, browser, baseURL }) => {
  const me = await createAccount(baseURL!, "Rita Reintenta");
  const other = await createAccount(baseURL!, "Tomi Tarde");
  await signIn(page, me);
  const myId = (await (await page.request.get("/api/me")).json()).user.id as string;

  // La primera carga falla: error con Reintentar, no "Todavía no hay toques"
  let fail = true;
  await page.route("**/api/toques", (route) => fail ? route.abort() : route.continue());
  await page.goto("/toques");
  await expect(page.getByRole("alert").filter({ hasText: "No pudimos cargar los toques" })).toBeVisible();
  await expect(page.getByText("Todavía no hay toques")).toHaveCount(0);
  fail = false;
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByText("Todavía no hay toques")).toBeVisible();

  const otherPage = await browser.newPage({ baseURL });
  try {
    await signIn(otherPage, other);
    await expect(await otherPage.request.post(`/api/users/${myId}/toques`, { data: { kind: "corazon" }, headers: { Origin: baseURL! } })).toBeOK();
  } finally {
    await otherPage.close();
  }

  // Tirar para actualizar en la solapa Toques recarga los toques
  const reloaded = page.waitForResponse((r) => r.url().endsWith("/api/toques") && r.ok());
  await page.locator(".page").evaluate((el) => {
    const touch = (y: number) => new Touch({ identifier: 1, target: el, clientX: 180, clientY: y });
    el.dispatchEvent(new TouchEvent("touchstart", { touches: [touch(200)], bubbles: true }));
    el.dispatchEvent(new TouchEvent("touchmove", { touches: [touch(400)], bubbles: true, cancelable: true }));
    el.dispatchEvent(new TouchEvent("touchend", { touches: [], bubbles: true }));
  });
  await reloaded;
  await expect(page.getByRole("link", { name: new RegExp(`^${other.name}: te mandó un toque`) })).toBeVisible();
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
  const dot = (p: typeof page) => p.getByRole("navigation", { name: "Secciones" }).getByRole("link", { name: /^Mensajes/ }).locator(".badge--dot");
  const row = (who: typeof tomi, isNew: boolean) => page.getByRole("link", { name: new RegExp(`^${who.name}: te mandó un toque, Fuego${isNew ? ", nuevo" : ""}$`) });
  const other = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 } });
  try {
    const computer = await other.newPage();
    await signIn(computer, me);
    await send(tomi);
    await expect(dot(computer)).toHaveAccessibleName("1 toque nuevo");

    await page.goto("/toques");
    await expect(row(tomi, true)).toBeVisible();
    await expect(dot(computer)).toHaveCount(0);

    await send(juan);
    await expect(row(juan, true)).toBeVisible();
    await expect(row(tomi, true)).toBeVisible();
    await expect(dot(page)).toHaveCount(0);
    await expect(dot(computer)).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("toques.png") });

    // Al volver a entrar ya no son nuevos
    await page.reload();
    await expect(row(juan, false)).toBeVisible();
    await expect(page.locator(".inbox__new")).toHaveCount(0);
  } finally {
    await other.close();
  }
});
