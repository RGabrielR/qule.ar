import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

// Al abrir la app, la bandeja se pide por HTTP y los mensajes llegan por el socket: uno que cae entre una cosa y la
// otra tiene que verse igual, sin recargar.
test("un mensaje privado aparece en la bandeja aunque llegue antes de que se conecte el chat en vivo", async ({ page, browser, baseURL }) => {
  const headers = { Origin: baseURL! };
  const sender = await createAccount(baseURL!, "Val Bandeja");
  const reader = await createAccount(baseURL!, "Álex Bandeja");
  await signIn(page, reader);
  const other = await browser.newPage({ baseURL });
  let release = () => {};
  const released = new Promise<void>((resolve) => { release = resolve; });
  try {
    await signIn(other, sender);
    const { user: { id: userId } } = await (await page.request.get("/api/me")).json();
    const { id } = await (await other.request.post("/api/conversations", { data: { userId }, headers })).json();
    const send = async (body: string) =>
      expect(await other.request.post(`/api/conversations/${id}/messages`, { data: { body }, headers })).toBeOK();
    await send("El de antes");

    let inboxes = 0;
    page.on("request", (request) => { if (["/api/start", "/api/conversations"].includes(new URL(request.url()).pathname)) inboxes++; });
    await page.routeWebSocket("**/socket.io/**", async (socket) => {
      await released;
      socket.connectToServer();
    });
    await page.goto("/mensajes");
    const row = page.locator(".inbox__row", { hasText: sender.name });
    await expect(row).toContainText("El de antes");

    await send("El que llegó en el medio");
    release();
    await expect(row).toContainText("El que llegó en el medio");
    // Se pide una vez más y listo
    await page.waitForTimeout(500);
    expect(inboxes).toBe(2);
  } finally {
    release();
    await other.close();
  }
});
