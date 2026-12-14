import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { createAccount, signIn } from "./fixtures";

test("el tiempo de una foto temporal corre desde que se ve, no desde que se abre", async ({ page, browser, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const me = await createAccount(baseURL!, "Mira Temporal");
  const other = await createAccount(baseURL!, "Manda Temporal");
  await signIn(page, me);
  const myId = (await (await page.request.get("/api/me")).json()).user.id as string;
  const otherPage = await browser.newPage({ baseURL });
  let chatId: string;
  try {
    await signIn(otherPage, other);
    const headers = { Origin: baseURL! };
    chatId = (await (await otherPage.request.post("/api/conversations", { headers, data: { userId: myId } })).json()).id;
    const photo = await sharp({ create: { width: 600, height: 800, channels: 3, background: { r: 160, g: 90, b: 120 } } }).png().toBuffer();
    await expect(await otherPage.request.post(`/api/conversations/${chatId}/messages`, {
      headers, multipart: { file: { name: "foto.png", mimeType: "image/png", buffer: photo }, expiring: "1" },
    })).toBeOK();
  } finally {
    await otherPage.close();
  }

  await page.goto(`/mensajes/${chatId}`);
  // La foto tarda en llegar: mientras tanto no se descuenta nada
  let release!: () => void;
  const arrived = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/files/**", async (route) => { await arrived; await route.continue(); });
  await page.getByRole("button", { name: /tocá para ver/ }).click();
  const temporal = page.getByRole("dialog", { name: "Foto temporal" });
  await expect(temporal).toContainText("Cargando la foto…");
  await page.waitForTimeout(2500);
  await expect(temporal).toContainText("Cargando la foto…");
  release();
  await expect(temporal).toContainText("Se cierra en 10 s");
});
