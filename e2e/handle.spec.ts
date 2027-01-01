import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });

const uniqueHandle = () => `fede_${randomUUID().slice(0, 8)}`;

async function giveHandle(page: Page, origin: string, handle: string) {
  const res = await page.request.put("/api/me/handle", { headers: { Origin: origin }, data: { handle } });
  await expect(res).toBeOK();
}

test("elige su usuario una sola vez, lo comparte, y el link lleva al perfil después de entrar", async ({ page, browser, baseURL }) => {
  const origin = baseURL!;
  const owner = await createAccount(origin, "Fede Usuario");
  const account = await createAccount(origin, "Sol Visitante");
  const handle = uniqueHandle();
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: async (data: ShareData) => sessionStorage.setItem("test:share", data.url ?? "") });
  });
  await signIn(page, owner);
  await page.goto("/yo");
  await page.getByRole("button", { name: "Elegir", exact: true }).tap();
  const sheet = page.getByRole("dialog");
  const input = sheet.getByLabel("Usuario", { exact: true });
  await input.fill("peña.ba");
  await sheet.getByRole("button", { name: "Seguir" }).tap();
  await expect(sheet.getByRole("alert")).toHaveText("Usá solo letras sin tilde, números y guion bajo.");
  await input.fill("admin");
  await sheet.getByRole("button", { name: "Seguir" }).tap();
  await expect(sheet.getByRole("alert")).toHaveText("Ese usuario no está disponible. Probá con otro.");

  await input.fill(`@${handle.toUpperCase()}`);
  await expect(sheet.getByText(`${new URL(origin).host}/${handle}`)).toBeVisible();
  await sheet.getByRole("button", { name: "Seguir" }).tap();
  await expect(sheet.getByRole("heading", { name: `¿Querés ser @${handle}?` })).toBeVisible();
  await expect(sheet.getByText("No vas a poder cambiarlo.")).toBeVisible();
  await sheet.getByRole("button", { name: "Sí, es ese" }).tap();
  await expect(page.getByText(`@${handle}`, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Elegir", exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "Compartir mi perfil", exact: true }).tap();
  const url = new URL(`/${handle}`, origin).href;
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("test:share"))).toBe(url);

  const visitor = await browser.newPage({ baseURL, viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  try {
    await visitor.goto(url);
    await expect(visitor).toHaveURL(new URL(`/entrar?usuario=${handle}`, origin).href);
    await expect(visitor.getByText(owner.name)).toHaveCount(0);
    await visitor.getByRole("textbox", { name: "Email", exact: true }).fill(account.email);
    await visitor.getByLabel("Contraseña", { exact: true }).fill(account.password);
    await visitor.getByRole("button", { name: "Entrar", exact: true }).tap();
    await expect(visitor).toHaveURL(url);
    await expect(visitor.getByRole("heading", { name: owner.name })).toBeVisible();
    await expect(visitor.getByText(`@${handle}`, { exact: true })).toBeVisible();
    // Con arroba y en mayúsculas también
    await visitor.goto(`/@${handle.toUpperCase()}`);
    await expect(visitor.getByRole("heading", { name: owner.name })).toBeVisible();
    await visitor.goto("/nadie_con_este");
    await expect(visitor.getByText("Este perfil no está disponible")).toBeVisible();
    // Una dirección que no puede ser de nadie vuelve al inicio, como antes
    await visitor.goto("/no-es-un-usuario");
    await expect(visitor).toHaveURL(new URL("/cerca", origin).href);
  } finally {
    await visitor.close();
  }
});

test("en Mensajes se encuentra por el usuario, con y sin chat", async ({ page, browser, baseURL }) => {
  const origin = baseURL!;
  const owner = await createAccount(origin, "Lucas Buscado");
  const account = await createAccount(origin, "Teo Busca");
  const handle = uniqueHandle();
  const other = await browser.newPage({ baseURL });
  let ownerId = "";
  try {
    await signIn(other, owner);
    await giveHandle(other, origin, handle);
    ownerId = (await (await other.request.get("/api/me")).json()).user.id;
  } finally {
    await other.close();
  }

  await signIn(page, account);
  await page.getByRole("link", { name: "Mensajes", exact: true }).tap();
  const search = page.getByRole("searchbox", { name: "Buscar por nombre o @usuario" });
  // Sin chats también se puede buscar. Una parte del usuario no alcanza
  await search.fill(`@${handle.slice(0, -1)}`);
  await expect(page.getByText("No encontramos a nadie con ese usuario.")).toBeVisible();
  await search.fill(`@${handle}`);
  const found = page.getByRole("region", { name: "Persona con ese usuario" });
  await expect(found.getByText(owner.name)).toBeVisible();
  await found.getByRole("link").tap();
  await expect(page).toHaveURL(new URL(`/perfil/${ownerId}`, origin).href);

  const conversation = await page.request.post("/api/conversations", { headers: { Origin: origin }, data: { userId: ownerId } });
  const { id } = await conversation.json();
  await expect(await page.request.post(`/api/conversations/${id}/messages`, { headers: { Origin: origin }, data: { body: "Hola" } })).toBeOK();
  await page.goto("/mensajes");
  const row = page.getByRole("listitem").filter({ hasText: owner.name });
  await expect(row).toBeVisible();
  // Con chat alcanza una parte, y no aparece dos veces
  await search.fill(handle.slice(5, 11));
  await expect(row).toBeVisible();
  await search.fill(`@${handle}`);
  await expect(row).toBeVisible();
  await expect(found).toHaveCount(0);
  await search.fill("nadie así");
  await expect(row).toHaveCount(0);
  await expect(page.getByText("No hay conversaciones que coincidan.")).toBeVisible();
});

test("moderación le puede sacar el usuario a alguien desde Personas", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Admin Prueba"));
  // La administración general sale de la configuración del servidor: acá se simula (el API tiene su prueba en handles.test.ts)
  const mock = (path: string, json: () => unknown) => page.route((url) => url.pathname === path, (route) => route.fulfill({ json: json() }));
  await page.route((url) => url.pathname === "/api/me", async (route) => {
    const me = await (await route.fetch()).json();
    await route.fulfill({ json: { ...me, user: { ...me.user, isAdmin: true, access: ["owner", "reports", "sanctions", "appeals"] } } });
  });
  await mock("/api/admin/stats", () => ({ users: 10, groups: 2, openReports: 0, suspended: 0, openAppeals: 0 }));
  await mock("/api/admin/reports", () => []);
  await mock("/api/admin/report-spam", () => ({ alerts: [], muted: [] }));
  let handle: string | undefined = "fede_ba";
  await mock("/api/admin/people", () => ({
    people: [{
      id: "p1", name: "Fede", handle, age: 30, photo: null, joinedAt: "2026-12-01T12:00:00Z", owner: false, permissions: [],
      suspendedAt: null, suspendedUntil: null, suspendReason: null, hidden: false, openReports: 0,
    }],
    more: false,
  }));
  await page.route((url) => url.pathname === "/api/admin/users/p1/handle", async (route) => {
    expect(route.request().method()).toBe("DELETE");
    handle = undefined;
    await route.fulfill({ json: { ok: true } });
  });

  // El cartel para activar avisos aparece un momento después y tapa los botones de abajo
  const banner = page.getByRole("region", { name: "Activar avisos" });
  await page.addLocatorHandler(banner, () => banner.getByRole("button", { name: "Ahora no" }).tap());
  await page.goto("/admin");
  await page.getByRole("tab", { name: "Personas" }).tap();
  const people = page.getByRole("list", { name: "Personas" });
  await expect(people.getByText("@fede_ba", { exact: true })).toBeVisible();
  await people.getByRole("button", { name: "Sacar usuario" }).tap();
  const sheet = page.getByRole("dialog", { name: "¿Sacarle @fede_ba a Fede?" });
  await sheet.getByRole("button", { name: "Sacar usuario" }).tap();
  await expect(sheet).toHaveCount(0);
  await expect(people.getByText("Fede", { exact: true })).toBeVisible();
  await expect(people.getByText("@fede_ba")).toHaveCount(0);
  await expect(people.getByRole("button", { name: "Sacar usuario" })).toHaveCount(0);
});
