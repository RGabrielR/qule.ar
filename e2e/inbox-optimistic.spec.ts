import { expect, test } from "@playwright/test";
import { createAccount, separateStart, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 640 } });

test("bloquear o vaciar un chat lo saca de la bandeja en el acto, sin recargarla ni volver arriba; si falla, vuelve", async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const me = await createAccount(baseURL!, "Bandeja");
  await signIn(page, me);
  const myId = (await (await page.request.get("/api/me")).json()).user.id as string;
  // Varios chats, así la bandeja tiene para desplazarse
  const names: string[] = [];
  for (let i = 0; i < 10; i++) {
    const other = await createAccount(baseURL!, `Persona ${i}`);
    names.push(other.name);
    const p = await browser.newPage({ baseURL });
    await signIn(p, other);
    const headers = { Origin: baseURL! };
    const { id } = await (await p.request.post("/api/conversations", { headers, data: { userId: myId } })).json();
    await expect(await p.request.post(`/api/conversations/${id}/messages`, { headers, data: { body: `Hola ${i}` } })).toBeOK();
    await p.close();
  }

  await page.goto("/mensajes");
  const rows = page.locator(".inbox__row");
  await expect(rows).toHaveCount(10);
  // El aviso para activar notificaciones flota abajo y taparía parte del menú
  await page.getByRole("button", { name: "Ahora no" }).click();
  const scroller = page.locator(".page").first();
  await scroller.evaluate((el) => el.scrollTo(0, 160));
  const before = await scroller.evaluate((el) => el.scrollTop);
  expect(before).toBeGreaterThan(100);

  const act = async (name: string, action: "Bloquear" | "Vaciar chat") => {
    await page.locator(".inbox__row", { hasText: name }).locator(".inbox__item").press("Shift+F10");
    // Con el teclado: al hacer clic, Playwright puede desplazar la lista por su cuenta, y acá se mide que no se mueva
    await page.getByRole("menuitem", { name: action }).press("Enter");
    await page.getByRole("dialog").getByRole("button", { name: action }).click();
  };

  // Bloquear: la fila se va enseguida, la lista no se vacía (sin esqueleto) y el lugar se mantiene
  await act(names[3], "Bloquear");
  await expect(page.locator(".inbox__row", { hasText: names[3] })).toHaveCount(0);
  await expect(rows).toHaveCount(9);
  await expect(page.locator(".skeleton, [class*=skeleton]")).toHaveCount(0);
  expect(Math.abs((await scroller.evaluate((el) => el.scrollTop)) - before)).toBeLessThan(80);

  // Vaciar con el servidor caído: vuelve a su lugar y se avisa
  await page.route("**/api/conversations/*", (route) =>
    route.request().method() === "DELETE" ? route.fulfill({ status: 500, json: { error: "caído" } }) : route.continue());
  await act(names[5], "Vaciar chat");
  await expect(page.getByRole("alert")).toContainText("No se pudo vaciar el chat");
  await expect(page.locator(".inbox__row", { hasText: names[5] })).toHaveCount(1);
  await expect(rows).toHaveCount(9);
});

test("desde adentro del chat, si el bloqueo falla se avisa y no se sale", async ({ page, baseURL }) => {
  const other = await createAccount(baseURL!, "Otra persona");
  await signIn(page, other);
  const otherId = (await (await page.request.get("/api/me")).json()).user.id as string;
  await page.context().clearCookies();
  await signIn(page, await createAccount(baseURL!, "Quien bloquea"));
  const { id } = await (await page.request.post("/api/conversations", { headers: { Origin: baseURL! }, data: { userId: otherId } })).json();
  let fail = true;
  await page.route("**/api/blocks", (route) =>
    fail && route.request().method() === "POST" ? route.fulfill({ status: 500, json: { error: "caído" } }) : route.continue());
  await page.goto(`/mensajes/${id}`);
  await page.getByRole("button", { name: "Opciones del chat" }).click();
  await page.getByRole("menuitem", { name: "Bloquear" }).click();
  const dialog = page.getByRole("dialog", { name: `¿Bloquear a ${other.name}?` });
  await dialog.getByRole("button", { name: "Bloquear" }).click();
  await expect(dialog.getByRole("alert")).toContainText("No se pudo bloquear");
  await expect(page).toHaveURL(new RegExp(`/mensajes/${id}$`));

  fail = false;
  await dialog.getByRole("button", { name: "Bloquear" }).click();
  await expect(page).toHaveURL(/\/mensajes$/);
});

test("bloquear a alguien de los chats anteriores también lo saca de la lista", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Anterior"));
  const otherId = (await (await page.request.get("/api/me")).json()).user.id as string;
  await page.context().clearCookies();
  await signIn(page, await createAccount(baseURL!, "Bandeja larga"));
  // Una bandeja larga de mentira; solo la persona del chat 100 existe, para que el bloqueo sea de verdad
  const chat = (n: number) => {
    const at = new Date(Date.UTC(2026, 0, 1) - n * 60_000).toISOString();
    return {
      id: `c${String(n).padStart(3, "0")}`, lastMessageAt: at, unread: 0,
      other: { id: n === 100 ? otherId : `p${n}`, name: `Persona ${n}`, photo: null, presence: "offline" },
      last: {
        id: `m${n}`, conversationId: `c${n}`, senderId: `p${n}`, kind: "text", body: `Hola ${n}`, photo: null,
        expiring: false, opened: false, readAt: at, createdAt: at, replyTo: null, reactions: [],
      },
    };
  };
  let blocked = false;
  await separateStart(page);
  await page.route((url) => url.pathname === "/api/conversations", (route) => {
    const older = new URL(route.request().url()).searchParams.has("before");
    const list = older ? [100, 101, 102] : Array.from({ length: 100 }, (_, i) => i);
    return route.fulfill({ json: list.filter((n) => !blocked || n !== 100).map(chat) });
  });
  await page.route("**/api/blocks", (route) => { blocked = true; return route.continue(); });
  await page.goto("/mensajes");
  // El aviso para activar notificaciones flota abajo y tapa el final de la lista
  await expect(page.getByText("Persona 99", { exact: true })).toBeAttached();
  await page.getByRole("button", { name: "Ahora no" }).click();
  await page.getByRole("button", { name: "Cargar chats anteriores" }).click();
  const row = (n: number) => page.locator(".inbox__row", { has: page.getByText(`Persona ${n}`, { exact: true }) });
  await expect(row(102)).toHaveCount(1);
  await row(100).locator(".inbox__item").press("Shift+F10");
  await page.getByRole("menuitem", { name: "Bloquear" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Bloquear" }).click();
  await expect(row(100)).toHaveCount(0);
  await expect(row(101)).toHaveCount(1);
  await expect(row(102)).toHaveCount(1);
});
