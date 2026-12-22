import { expect, test } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

// La vista de compu: desde 1024 px, barra lateral y lista y detalle lado a lado
test.use({ viewport: { width: 1280, height: 800 } });

test("en compu, las pestañas van al costado y la charla se abre al lado de la bandeja", async ({ page, baseURL }) => {
  const me = await createAccount(baseURL!, "Rocío Compu");
  const other = await createAccount(baseURL!, "Sergio Compu");
  await signIn(page, me);

  const nav = page.getByRole("navigation", { name: "Secciones" });
  const box = await nav.boundingBox();
  expect(box!.x).toBe(0);
  expect(box!.height).toBe(800);

  // Charla nueva por la API, con un mensaje
  const conv = await page.request.post("/api/conversations", { data: { userId: await idOf(page, other.name) }, headers: { Origin: baseURL! } });
  await expect(conv).toBeOK();
  const { id } = await conv.json();
  await expect(await page.request.post(`/api/conversations/${id}/messages`, { data: { body: "Hola desde la compu" }, headers: { Origin: baseURL! } })).toBeOK();

  await nav.getByRole("link", { name: "Mensajes", exact: true }).click();
  await expect(page.getByText("Elegí una charla")).toBeVisible();
  const row = page.locator(".inbox__item").filter({ hasText: other.name });
  await row.click();
  await expect(page).toHaveURL(new RegExp(`/mensajes/${id}$`));
  // La bandeja sigue a la vista y marca la charla abierta
  await expect(page.getByRole("heading", { name: "Mensajes" })).toBeVisible();
  await expect(row).toHaveAttribute("aria-current", "page");
  const active = page.locator(".inbox__main").filter({ has: row });
  const leftEdge = await active.evaluate((el) => {
    const marker = getComputedStyle(el, "::before");
    const avatar = el.querySelector(".inbox__avatar")!.getBoundingClientRect();
    return marker.content !== "none" && marker.left === "0px" && avatar.x === el.getBoundingClientRect().x;
  });
  expect(leftEdge).toBe(true);
  await expect(page.getByRole("textbox", { name: "Mensaje", exact: true })).toBeVisible();
  await expect(nav).toBeVisible();
});

test("en compu, al crear un grupo se cierra la hoja y el chat queda abierto al lado de la lista", async ({ page, baseURL }) => {
  const owner = await createAccount(baseURL!, "Crea Compu");
  await signIn(page, owner);
  const name = uniqueName("Mates en la plaza");

  await page.goto("/grupos");
  await page.getByRole("button", { name: "Crear", exact: true }).click();
  const create = page.getByRole("dialog", { name: "Crear un grupo" });
  await create.getByRole("textbox", { name: "Nombre" }).fill(name);
  await create.getByRole("button", { name: "Crear grupo", exact: true }).click();

  await expect(page).toHaveURL(/\/grupos\/[^/?]+$/);
  await expect(create).toHaveCount(0);
  await expect(page.locator(".split__list").getByText(name)).toBeVisible();
  await expect(page.locator(".split__chat").getByRole("textbox", { name: /Mensaje|Escribí/ })).toBeVisible();
});

test("mientras se crea un grupo, la hoja no se puede cerrar; si falla, sí", async ({ page, baseURL }) => {
  const owner = await createAccount(baseURL!, "Espera Compu");
  await signIn(page, owner);

  // La creación queda esperando hasta que la prueba la suelta, y ahí falla
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route((url) => url.pathname === "/api/groups", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await held;
    await route.fulfill({ status: 500, json: { error: "No se pudo crear" } });
  });

  await page.goto("/grupos");
  await page.getByRole("button", { name: "Crear", exact: true }).click();
  const create = page.getByRole("dialog", { name: "Crear un grupo" });
  await create.getByRole("textbox", { name: "Nombre" }).fill(uniqueName("Truco los jueves"));
  await create.getByRole("button", { name: "Crear grupo", exact: true }).click();
  await expect(create.getByRole("button", { name: "Creando…" })).toBeDisabled();

  const cancel = create.getByRole("button", { name: "Cancelar" });
  await expect(cancel).toBeDisabled();
  await page.keyboard.press("Escape");
  await page.locator(".sheet-backdrop").click({ position: { x: 5, y: 5 } });
  await expect(create).toBeVisible();

  release();
  await expect(create.getByRole("alert")).toBeVisible();
  await cancel.click();
  await expect(create).toHaveCount(0);
  await expect(page).toHaveURL(/\/grupos$/);
});

test("en compu, los detalles de un grupo se abren a la derecha del chat", async ({ page, baseURL }) => {
  const owner = await createAccount(baseURL!, "Ana Compu");
  await signIn(page, owner);
  const name = uniqueName("Caminatas por la costanera");
  const created = await page.request.post("/api/groups", { data: { name }, headers: { Origin: baseURL! } });
  await expect(created).toBeOK();
  const { id } = await created.json();

  await page.goto(`/grupos/${id}/info`);
  await expect(page.locator(".split__aside").getByText("Miembros")).toBeVisible();
  await expect(page.locator(".split__chat").getByRole("textbox", { name: /Mensaje|Escribí/ })).toBeVisible();
  await expect(page.locator(".split__list").getByRole("heading", { name: "Grupos" })).toBeVisible();
});

test("en compu, una foto grande del grupo entra entera en la pantalla (#344)", async ({ page, baseURL }) => {
  const owner = await createAccount(baseURL!, "Foto Compu");
  await signIn(page, owner);
  const created = await page.request.post("/api/groups", { data: { name: uniqueName("Fotos en la compu") }, headers: { Origin: baseURL! } });
  await expect(created).toBeOK();
  const { id } = await created.json();

  // El piloto de fotos va por grupo y se prende con una variable del servidor: acá se simula
  await page.route((url) => url.pathname === `/api/groups/${id}`, async (route) => {
    const info = await (await route.fetch()).json();
    await route.fulfill({ json: { ...info, photoPilot: true } });
  });
  const photo = (n: number) => ({
    id: `foto${n}`, groupId: id, body: null, status: "published", scheduledAt: new Date().toISOString(), photo: "available",
    author: { id: "alguien", name: "Alguien", photo: null, explicit: false }, replyTo: null, reactions: [],
  });
  await page.route((url) => url.pathname === `/api/groups/${id}/photos`, (route) =>
    route.fulfill({ json: { photos: [photo(1), photo(2)], hasOlder: false, hasNewer: false } }));
  const size = { foto1: [1200, 1600], foto2: [1600, 900] } as const;
  await page.route(/\/messages\/foto\d\/photo$/, (route) => {
    const [width, height] = size[route.request().url().match(/foto\d/)![0] as keyof typeof size];
    return route.fulfill({ contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="teal"/></svg>` });
  });

  await page.goto(`/grupos/${id}`);
  await page.getByRole("button", { name: /Opciones|Más/ }).first().click();
  await page.getByRole("button", { name: "Ver fotos del grupo" }).click();
  for (const n of [0, 1]) {
    const item = page.locator(".photo-feed__item").nth(n);
    await item.scrollIntoViewIfNeeded();
    const img = item.locator(".photo-feed__photo img");
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
    const [box, place, author] = [await img.boundingBox(), await item.boundingBox(), await item.locator(".photo-feed__author").boundingBox()];
    expect(box!.height).toBeGreaterThan(300);
    expect(box!.y).toBeGreaterThanOrEqual(place!.y);
    expect(box!.y + box!.height).toBeLessThanOrEqual(author!.y + 1);
    expect(box!.width).toBeLessThanOrEqual(1280);
  }
});

test("Moderación en compu: lista de temas y el elegido al lado, con teclado", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Admin Compu"));
  await page.route((url) => url.pathname === "/api/me", async (route) => {
    const me = await (await route.fetch()).json();
    await route.fulfill({ json: { ...me, user: { ...me.user, isAdmin: true, access: ["reports", "sanctions"] } } });
  });
  await page.route((url) => url.pathname === "/api/admin/stats", (route) =>
    route.fulfill({ json: { users: 10, groups: 2, openReports: 2, suspended: 0, openAppeals: 0 } }));
  const now = Date.now();
  const report = (n: number, name: string, reason: string, details: string) => ({
    id: `r${n}`, subject: `u:p${n}`, subjectReporters: 1, reporterMuted: false, reason, details, status: "open", urgent: false, automatic: false,
    targetAutoHidden: false, targetAutoSuspendAt: null, resolution: null, createdAt: new Date(now - n * 60_000).toISOString(),
    messageId: null, messageKind: null, message: null, reporter: null, reporterHidden: true,
    target: { id: `p${n}`, name, age: 30, photo: null }, group: null, evidenceFiles: 0, photoVerification: false, photoEvidence: false,
    targetSuspendedAt: null, targetReportCount: n,
  });
  const first = report(1, "Perfil Uno", "spam", "Manda links");
  const messageReport = {
    ...first, id: "r3", createdAt: new Date(now - 3 * 60_000).toISOString(), details: null,
    messageId: "m3", messageKind: "dm", message: { body: "Mensaje reportado", photo: false, hidden: false, deleted: false },
  };
  let deleted = false;
  await page.route("**/api/admin/reports/r3/delete-message", (route) => {
    deleted = true;
    return route.fulfill({ json: { ok: true } });
  });
  await page.route((url) => url.pathname === "/api/admin/reports", (route) => route.fulfill({
    json: new URL(route.request().url()).searchParams.get("status") === "closed" ? [] : [
      first,
      { ...report(2, "Perfil Dos", "amenazas o violencia", "Mensaje intimidante"), urgent: true },
      ...(deleted ? [] : [messageReport]),
    ],
  }));
  await page.route((url) => url.pathname === "/api/admin/report-spam", (route) => route.fulfill({ json: { alerts: [], muted: [] } }));
  let receivedHistoryRequested = false;
  await page.route((url) => /\/api\/admin\/reports\/r\d\/history$/.test(url.pathname), (route) => {
    receivedHistoryRequested = true;
    const url = new URL(route.request().url());
    const older = url.searchParams.has("before");
    return route.fulfill({ json: { items: [{
      id: older ? "mas-antiguo" : "anterior", reason: "spam", status: "dismissed", resolution: null,
      createdAt: new Date(now - (older ? 2 : 1) * 86_400_000).toISOString(),
      details: older ? "Comentario de la segunda página" : "Comentario de un reporte anterior", targetName: null,
    }], next: !older && url.pathname.endsWith("/r1/history") ? "anterior" : null } });
  });
  // El historial completo de cada cuenta
  const day = 24 * 60 * 60_000;
  await page.route((url) => /^\/api\/admin\/users\/p\d\/history$/.test(url.pathname), (route) => route.fulfill({
    json: route.request().url().includes("/p2/") ? {
      createdAt: new Date(now - 400 * day).toISOString(), suspendedAt: null, suspendReason: null, reportCount: 3,
      reports: [
        { id: "x1", reason: "acoso", details: "Insultos en un grupo", status: "actioned", resolution: "Mensaje borrado", messageKind: "group", automatic: false, createdAt: new Date(now - 30 * day).toISOString(), resolvedAt: null },
      ],
      reportsMade: { total: 4, dismissed: 3, mutedAt: new Date(now - 20 * day).toISOString() },
      actions: [
        { id: "a1", action: "Borró un mensaje reportado", details: null, reportId: "x1", actor: null, createdAt: new Date(now - 29 * day).toISOString() },
        { id: "a2", action: "Reactivó una cuenta", details: null, reportId: null, actor: null, createdAt: new Date(now - 10 * day).toISOString() },
      ],
      appeals: [
        { id: "p1", status: "lifted", suspendReason: "Acoso", suspendedAt: new Date(now - 15 * day).toISOString(), createdAt: new Date(now - 14 * day).toISOString(), reviewedAt: new Date(now - 10 * day).toISOString(), body: null, extra: null, response: null },
      ],
      more: false,
    } : {
      createdAt: new Date(now - 2 * day).toISOString(), suspendedAt: null, suspendReason: null, reportCount: 1,
      reports: [], reportsMade: { total: 0, dismissed: 0, mutedAt: null }, actions: [], appeals: [], more: false,
    },
  }));

  await page.goto("/admin");
  await expect(page.getByRole("navigation", { name: "Secciones" }).getByRole("link", { name: "Moderación" })).toHaveAttribute("aria-current", "page");
  const list = page.getByRole("region", { name: "Temas reportados" });
  const detail = page.getByRole("region", { name: "Tema elegido" });
  await expect(list.getByRole("list").getByRole("button").first()).toHaveAccessibleName(/Perfil Uno/);
  await expect(list.getByRole("button", { name: /Perfil Uno/ })).toHaveAttribute("aria-current", "true");
  await expect(detail.getByText("Mensaje reportado", { exact: true })).toBeVisible();
  // Cerrado no pide nada: los recibidos se cargan recién al abrirlo
  expect(receivedHistoryRequested).toBe(false);
  await detail.getByText("Ver reportes recibidos", { exact: true }).click();
  await expect(detail.getByText("Comentario de un reporte anterior")).toBeVisible();
  expect(receivedHistoryRequested).toBe(true);
  await expect(detail.getByText("Descartado", { exact: true })).toBeVisible();
  await expect(detail.getByRole("heading", { name: "Reportes enviados por esta cuenta" })).toHaveCount(0);
  await detail.getByRole("button", { name: "Mostrar más" }).click();
  await expect(detail.getByText("Comentario de la segunda página")).toBeVisible();
  await detail.getByRole("button", { name: "Borrar este mensaje" }).click();
  await expect(detail.getByRole("button", { name: "Borrar este mensaje" })).toHaveCount(0);
  await expect(detail.getByText("“Manda links”")).toBeVisible();
  await expect(detail.getByText("Comentario de la segunda página")).toBeVisible();

  const history = detail.getByRole("region", { name: "Historial" });
  await expect(history.getByText("No reportó a nadie")).toBeVisible();
  await expect(history.getByText(/Nada más/)).toBeVisible();

  await page.keyboard.press("j");
  await expect(list.getByRole("button", { name: /Perfil Dos/ })).toHaveAttribute("aria-current", "true");
  await expect(detail.getByText("“Mensaje intimidante”")).toBeVisible();
  await expect(detail.getByText("Comentario de la segunda página")).toHaveCount(0);
  await expect(detail.getByRole("button", { name: "Suspender", exact: true }).first()).toBeVisible();

  // Lo que ya pasó con esta cuenta: reportes resueltos, medidas y pedidos de revisión, de lo más nuevo a lo más viejo
  await expect(history.getByText("Hizo 4 reportes, 3 descartados")).toBeVisible();
  await expect(history.getByText(/Sus reportes no cuentan desde el/)).toBeVisible();
  const events = history.locator(".desk__event");
  await expect(events).toHaveCount(3);
  await expect(events.nth(0)).toContainText("Reactivó una cuenta");
  await expect(events.nth(1)).toContainText("Pidió revisar la suspensión");
  await expect(events.nth(1)).toContainText("Se levantó la suspensión");
  await expect(events.nth(2)).toContainText("Insultos en un grupo");
  await expect(events.nth(2)).toContainText("Mensaje borrado");
  await page.keyboard.press("ArrowUp");
  await expect(detail.getByText("Tema 1 de 2")).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.getByRole("region", { name: "Temas reportados" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Moderación" })).toBeVisible();
});

/** El id de una cuenta, buscándola por nombre en la grilla de Gente. */
async function idOf(page: import("@playwright/test").Page, name: string) {
  const res = await page.request.get("/api/nearby");
  const body = await res.json();
  const people: { id: string; name?: string; displayName?: string }[] = Array.isArray(body) ? body : body.people ?? body.items ?? [];
  const found = people.find((p) => (p.name ?? p.displayName) === name);
  if (!found) throw new Error(`No encontré a ${name} en /api/nearby: ${JSON.stringify(body).slice(0, 200)}`);
  return found.id;
}
