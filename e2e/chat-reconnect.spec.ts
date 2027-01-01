import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { createAccount, openProfile, signIn, uniqueName } from "./fixtures";

/** Corta y devuelve la conexión en vivo de la página, sin tocar los pedidos comunes. */
async function liveConnection(page: Page) {
  let online = Promise.resolve();
  let restore = () => {};
  const open = new Set<WebSocketRoute>();
  await page.routeWebSocket("**/socket.io/**", async (socket) => {
    await online;
    const server = socket.connectToServer();
    open.add(socket);
    server.onMessage((frame) => socket.send(frame));
    socket.onMessage((frame) => server.send(frame));
    // Al recargar o salir, la página cierra la suya
    socket.onClose(() => { open.delete(socket); void server.close(); });
  });
  return {
    /** Corta lo abierto y deja esperando los reintentos, como con mala señal. */
    async cut() {
      online = new Promise<void>((resolve) => { restore = resolve; });
      for (const socket of open) await socket.close();
      open.clear();
    },
    restore: () => restore(),
    connections: () => open.size,
  };
}

test("chat privado: al volver la conexión se pone al día con lo que llegó y lo que se borró", async ({ page, browser, baseURL }) => {
  const reader = await createAccount(baseURL!, "Luz Corte");
  const writer = await createAccount(baseURL!, "Mar Corte");
  const writerContext = await browser.newContext({ baseURL });
  const live = await liveConnection(page);
  try {
    await signIn(page, reader);
    await openProfile(page, writer);
    await page.getByRole("button", { name: "Mandar mensaje" }).click();
    await page.getByRole("textbox", { name: "Mensaje", exact: true }).waitFor();
    const path = new URL(page.url()).pathname.replace("/mensajes/", "/api/conversations/");
    const headers = { Origin: baseURL! };
    await expect(await page.request.post(`${path}/messages`, { data: { body: "Hola Mar" }, headers })).toBeOK();
    await signIn(await writerContext.newPage(), writer);
    const send = async (body: string) => {
      const response = await writerContext.request.post(`${path}/messages`, { data: { body }, headers });
      await expect(response).toBeOK();
      return (await response.json()).id as string;
    };
    const regretted = await send("Esto lo borro");
    await expect(page.getByText("Esto lo borro", { exact: true })).toBeVisible();

    await live.cut();
    await send("Llegó durante el corte");
    await expect(await writerContext.request.delete(`${path}/messages/${regretted}`, { headers })).toBeOK();
    await expect(page.getByText("Llegó durante el corte", { exact: true })).toHaveCount(0);

    live.restore();
    await expect(page.getByText("Llegó durante el corte", { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Esto lo borro", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Hola Mar", { exact: true })).toHaveCount(1);
    // Y sigue en vivo
    await send("Ya volvió");
    await expect(page.getByText("Ya volvió", { exact: true })).toHaveCount(1);
  } finally {
    await writerContext.close();
  }
});

test("chat privado: si la primera conexión tarda, no se pierde lo que llegó antes", async ({ page, browser, baseURL }) => {
  const reader = await createAccount(baseURL!, "Luz Tarde");
  const writer = await createAccount(baseURL!, "Mar Tarde");
  const writerContext = await browser.newContext({ baseURL });
  const live = await liveConnection(page);
  try {
    await signIn(page, reader);
    await openProfile(page, writer);
    await page.getByRole("button", { name: "Mandar mensaje" }).click();
    await page.getByRole("textbox", { name: "Mensaje", exact: true }).waitFor();
    const path = new URL(page.url()).pathname.replace("/mensajes/", "/api/conversations/");
    const headers = { Origin: baseURL! };
    await expect(await page.request.post(`${path}/messages`, { data: { body: "Hola Mar" }, headers })).toBeOK();
    await signIn(await writerContext.newPage(), writer);

    await live.cut();
    await page.reload();
    await expect(page.getByText("Hola Mar", { exact: true })).toBeVisible();
    expect(live.connections()).toBe(0);
    await expect(await writerContext.request.post(`${path}/messages`, { data: { body: "Antes de conectar" }, headers })).toBeOK();
    await expect(page.getByText("Antes de conectar", { exact: true })).toHaveCount(0);

    live.restore();
    await expect(page.getByText("Antes de conectar", { exact: true })).toBeVisible({ timeout: 15_000 });
  } finally {
    await writerContext.close();
  }
});

/** Una charla de mentira de `total` mensajes, de a 50 por página, como la del servidor. */
async function longChat(page: Page, total: number) {
  const other = { id: "p0", name: "Persona Larga", photo: null, presence: "offline" };
  const chat = { total };
  await page.route("**/api/conversations/c000", (route) => route.fulfill({ json: { id: "c000", other, muted: false } }));
  await page.route("**/api/conversations/c000/messages*", async (route) => {
    const beforeId = new URL(route.request().url()).searchParams.get("beforeId");
    const end = beforeId ? Number(beforeId.slice(1)) : chat.total;
    const start = Math.max(0, end - 50);
    const messages = Array.from({ length: end - start }, (_, i) => {
      const n = start + i;
      const at = new Date(Date.UTC(2026, 0, 1) + n * 60_000).toISOString();
      return {
        id: `m${String(n).padStart(3, "0")}`, conversationId: "c000", senderId: "p0", kind: "text", body: `Mensaje ${n}`, photo: null,
        expiring: false, opened: false, readAt: at, createdAt: at, replyTo: null, reactions: [],
      };
    });
    await route.fulfill({ json: { messages, hasMore: start > 0 } });
  });
  return chat;
}

test("chat privado: al reconectar conserva lo viejo ya cargado y no deja huecos", async ({ page, baseURL }) => {
  const live = await liveConnection(page);
  await signIn(page, await createAccount(baseURL!, "Historia Corte"));
  const chat = await longChat(page, 120);
  await page.goto("/mensajes/c000");
  const older = page.getByRole("button", { name: "Ver mensajes anteriores" });
  const message = (n: number) => page.getByText(`Mensaje ${n}`, { exact: true });
  await older.click();
  await expect(message(20)).toBeAttached();
  await expect.poll(live.connections).toBe(1);

  // Pocos mensajes nuevos: se suman, y la página vieja sigue
  await live.cut();
  chat.total = 123;
  live.restore();
  await expect(message(122)).toBeAttached({ timeout: 15_000 });
  await expect(message(20)).toHaveCount(1);
  await expect(message(72)).toHaveCount(1);
  await expect(older).toBeVisible();

  // Más de una página: queda la última, y lo del medio se puede pedir
  await expect.poll(live.connections).toBe(1);
  await live.cut();
  chat.total = 200;
  live.restore();
  await expect(message(199)).toBeAttached({ timeout: 15_000 });
  await expect(message(122)).toHaveCount(0);
  await older.click();
  await expect(message(122)).toHaveCount(1);
  await expect(message(100)).toHaveCount(1);
});

test("grupo: si se abre durante un corte, el aviso aparece al volver la conexión", async ({ page, baseURL }) => {
  const live = await liveConnection(page);
  await signIn(page, await createAccount(baseURL!, "Dueña Corte"));
  const headers = { Origin: baseURL! };
  const created = await page.request.post("/api/groups", { data: { name: uniqueName("Grupo con corte") }, headers });
  await expect(created).toBeOK();
  const { id } = await created.json();
  await page.goto(`/grupos/${id}`);
  await expect(page.getByText("Por ahora estás solo vos", { exact: true })).toBeVisible();

  const notice = page.getByText("Este grupo ahora es abierto: cualquiera puede entrar");
  const setOpen = async (openToAll: boolean) =>
    expect(await page.request.patch(`/api/groups/${id}`, { data: { openToAll }, headers })).toBeOK();
  // Se corta recién cuando el chat ya recibe en vivo: antes, la conexión puede estar a medio armar
  await expect(async () => {
    await setOpen(false);
    await setOpen(true);
    await expect(notice).toBeVisible({ timeout: 1000 });
  }).toPass();
  await setOpen(false);
  await expect(notice).toHaveCount(0);

  await live.cut();
  await setOpen(true);
  await expect(notice).toHaveCount(0);
  live.restore();
  await expect(notice).toBeVisible({ timeout: 15_000 });
});
