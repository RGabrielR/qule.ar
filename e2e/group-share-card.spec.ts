import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { createAccount, signIn, uniqueName } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 } });

/** Las cuentas de prueba son nuevas: habilitá los links en el historial sin esperar 24 h. */
async function unlockLinks(page: Page, endpoint: string) {
  await page.route(`**${endpoint}`, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const history = await response.json();
    for (const message of history.messages) message.canOpenLinks = true;
    await route.fulfill({ response, json: history });
  });
}

test("el link de un grupo se ve como tarjeta en el chat grupal y en el privado", async ({ page, browser, baseURL }) => {
  const origin = baseURL!;
  const headers = { Origin: origin };
  const owner = await createAccount(origin, "Dueña Tarjeta");
  const member = await createAccount(origin, "Miembro Tarjeta");
  await signIn(page, owner);

  const name = uniqueName("Caminatas del río");
  const description = "Salidas tranquilas por la costanera, todos los sábados.";
  const created = await page.request.post("/api/groups", { data: { name, description }, headers });
  await expect(created).toBeOK();
  const { id: groupId } = await created.json();
  const url = new URL(`/grupos/${groupId}`, origin).href;
  const group = await page.request.get(`/api/groups/${groupId}`);
  await expect(group).toBeOK();
  const { rules } = await group.json();
  await expect(await page.request.patch(`/api/groups/${groupId}`, {
    data: { rules: { ...rules, newAccountHours: 0 } }, headers,
  })).toBeOK();
  const photo = await sharp({ create: { width: 600, height: 600, channels: 3, background: "#53739e" } }).png().toBuffer();
  await expect(await page.request.post(`/api/groups/${groupId}/photo`, {
    headers, multipart: { file: { name: "grupo.png", mimeType: "image/png", buffer: photo } },
  })).toBeOK();

  // En el chat del grupo, para quien ya es miembro: tarjeta y botón para abrirlo.
  await expect(await page.request.post(`/api/groups/${groupId}/messages`, {
    data: { body: `Sumate: ${url}` }, headers,
  })).toBeOK();
  await unlockLinks(page, `/api/groups/${groupId}/messages`);
  await page.goto(`/grupos/${groupId}`);
  const groupLog = page.getByRole("log", { name: "Mensajes del grupo" });
  const groupCard = groupLog.locator(".group-share");
  await expect(groupCard).toBeVisible();
  await expect(groupCard.locator("img.gcard__icon--photo")).toBeVisible();
  await expect(groupCard).toContainText(name);
  await expect(groupCard).toContainText(description);
  await expect(groupLog).toContainText("Sumate:");
  await expect(groupCard).toHaveAttribute("href", `/grupos/${groupId}`);
  await expect(groupCard.getByRole("button")).toHaveCount(0);
  await expect(groupLog.getByText(url, { exact: false })).toHaveCount(0);

  // En el chat privado, para quien todavía no es miembro: tarjeta y botón para unirse.
  const memberPage = await browser.newPage({ baseURL, viewport: { width: 375, height: 812 } });
  try {
    await signIn(memberPage, member);
    const me = await (await memberPage.request.get("/api/me")).json();
    const conversation = await page.request.post("/api/conversations", { data: { userId: me.user.id }, headers });
    await expect(conversation).toBeOK();
    const { id: conversationId } = await conversation.json();
    await expect(await page.request.post(`/api/conversations/${conversationId}/messages`, {
      data: { body: url }, headers,
    })).toBeOK();

    await unlockLinks(memberPage, `/api/conversations/${conversationId}/messages`);
    await memberPage.goto(`/mensajes/${conversationId}`);
    const privateLog = memberPage.getByRole("log", { name: "Mensajes" });
    const privateCard = privateLog.locator(".group-share");
    await expect(privateCard).toBeVisible();
    await expect(privateCard.locator("img.gcard__icon--photo")).toBeVisible();
    await expect(privateCard).toContainText(name);
    await expect(privateCard).toContainText(description);
    await expect(privateCard).toHaveAttribute("href", `/grupos/${groupId}`);
    await expect(privateCard.getByRole("button")).toHaveCount(0);
    await expect(privateLog.getByText(url, { exact: false })).toHaveCount(0);
    // Tocar la tarjeta lleva al grupo; como todavía no es miembro, aparece la pantalla para pedir ingreso.
    await privateCard.click();
    await expect(memberPage).toHaveURL(new URL(`/grupos/${groupId}`, origin).href);
    await expect(memberPage.getByRole("button", { name: "Pedir ingreso", exact: true })).toBeVisible();

    await unlockLinks(page, `/api/conversations/${conversationId}/messages`);
    await page.goto(`/mensajes/${conversationId}`);
    const ownerCard = page.getByRole("log", { name: "Mensajes" }).locator(".group-share");
    await expect(ownerCard).toHaveAttribute("href", `/grupos/${groupId}`);
  } finally {
    await memberPage.close();
  }
});
