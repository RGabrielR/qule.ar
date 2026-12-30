import { expect, test } from "@playwright/test";
import { createAccount, openProfile, signIn } from "./fixtures";

// Con la app en segundo plano o el celular bloqueado el chat sigue abierto, pero nadie lo está leyendo (#527).
test("chat privado: lo que llega en segundo plano se marca leído recién al volver", async ({ page, browser, baseURL }) => {
  const reader = await createAccount(baseURL!, "Luz Fondo");
  const writer = await createAccount(baseURL!, "Mar Fondo");
  const writerContext = await browser.newContext({ baseURL });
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
    const isRead = async (id: string) => {
      const { messages } = await (await writerContext.request.get(`${path}/messages`)).json() as { messages: { id: string; readAt: string | null }[] };
      return Boolean(messages.find((m) => m.id === id)?.readAt);
    };
    const show = (state: "visible" | "hidden") => page.evaluate((value) => {
      Object.defineProperty(document, "visibilityState", { value, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);

    const seen = await send("Este lo ve");
    await expect.poll(() => isRead(seen)).toBe(true);

    await show("hidden");
    let receipts = 0;
    page.on("request", (request) => { if (request.url().endsWith("/read")) receipts += 1; });
    const unseen = await send("Llegó con el celu bloqueado");
    await expect(page.getByText("Llegó con el celu bloqueado", { exact: true })).toBeVisible();
    await page.waitForTimeout(1_000); // los "leído" salen a los 250 ms
    expect(receipts).toBe(0);
    expect(await isRead(unseen)).toBe(false);

    await show("visible");
    await expect.poll(() => isRead(unseen)).toBe(true);
  } finally {
    await writerContext.close();
  }
});
