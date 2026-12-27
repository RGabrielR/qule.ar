import { expect, test } from "@playwright/test";
import { createAccount, separateStart, signIn, uniqueName } from "./fixtures";

// Al abrir la app, la lista de grupos se pide por HTTP y los avisos llegan por el socket: una mención que cae entre
// una cosa y la otra tiene que verse igual, sin recargar.
for (const moment of ["antes de que se conecte el chat en vivo", "mientras se está pidiendo la lista"] as const) {
  test(`la @ aparece si te mencionan ${moment}`, async ({ page, browser, baseURL }) => {
    const beforeSocket = moment.startsWith("antes");
    const headers = { Origin: baseURL! };
    const owner = await createAccount(baseURL!, "Val Apertura");
    const member = await createAccount(baseURL!, "Álex Apertura");
    await signIn(page, member);
    const other = await browser.newPage({ baseURL });
    let release = () => {};
    const released = new Promise<void>((resolve) => { release = resolve; });
    try {
      await signIn(other, owner);
      const name = uniqueName("Grupo al abrir");
      const { id } = await (await other.request.post("/api/groups", { data: { name }, headers })).json();
      const { id: requestId } = await (await page.request.post(`/api/groups/${id}/requests`, { data: {}, headers })).json();
      await expect(await other.request.post(`/api/groups/${id}/requests/${requestId}/accept`, { headers })).toBeOK();
      const { user: { id: memberId } } = await (await page.request.get("/api/me")).json();

      let lists = 0;
      let mentionArrived = () => {};
      const arrived = new Promise<void>((resolve) => { mentionArrived = resolve; });
      let listAnswered = () => {};
      const answered = new Promise<void>((resolve) => { listAnswered = resolve; });
      await page.routeWebSocket("**/socket.io/**", async (socket) => {
        if (beforeSocket) await released;
        const server = socket.connectToServer();
        server.onMessage((message) => {
          socket.send(message);
          if (message.toString().includes('"group:mention"')) mentionArrived();
        });
      });
      await separateStart(page);
      await page.route("**/api/groups", async (route) => {
        lists++;
        if (beforeSocket || lists > 1) return route.continue();
        // La respuesta ya salió del servidor, sin la mención, y tarda en llegar
        const response = await route.fetch();
        listAnswered();
        await released;
        await route.fulfill({ response });
      });

      await page.goto("/grupos");
      const row = page.getByRole("link", { name: new RegExp(name) });
      if (beforeSocket) await expect(row).toBeVisible();
      else await answered;

      const mention = () => other.request.post(`/api/groups/${id}/messages`, {
        data: { body: `Hola @${member.name}`, mentions: [{ start: 5, end: 6 + member.name.length, userId: memberId }] },
        headers: { ...headers, "Idempotency-Key": crypto.randomUUID() },
      });
      if (!beforeSocket) await page.waitForTimeout(500); // que el socket termine de conectarse
      await expect(await mention()).toBeOK();
      if (!beforeSocket) await arrived;
      release();

      await expect(row.getByRole("img", { name: "Te mencionaron" })).toBeVisible();
      // Se pide una vez más y listo
      await page.waitForTimeout(500);
      expect(lists).toBe(2);
    } finally {
      release();
      await other.close();
    }
  });
}
