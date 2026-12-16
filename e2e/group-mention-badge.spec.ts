import { expect, test } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

for (const theme of ["oscuro", "penumbra"]) {
  test(`la @ de las menciones en ${theme}`, async ({ page, browser, baseURL }, testInfo) => {
    const headers = { Origin: baseURL! };
    const owner = await createAccount(baseURL!, "Val Arroba");
    const member = await createAccount(baseURL!, "Álex Arroba");
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    await signIn(page, member);
    const other = await browser.newPage({ baseURL });
    try {
      await signIn(other, owner);
      const name = uniqueName("Grupo con arroba");
      const created = await other.request.post("/api/groups", { data: { name }, headers });
      const { id } = await created.json();
      const applied = await page.request.post(`/api/groups/${id}/requests`, { data: {}, headers });
      const { id: requestId } = await applied.json();
      await expect(await other.request.post(`/api/groups/${id}/requests/${requestId}/accept`, { headers })).toBeOK();
      const { user: { id: memberId } } = await (await page.request.get("/api/me")).json();

      await page.goto("/grupos");
      const row = page.getByRole("link", { name: new RegExp(name) });
      await expect(row).toBeVisible();
      await expect(row.getByRole("img", { name: /Te mencionaron/ })).toHaveCount(0);

      // Llega en vivo, sin recargar
      const body = `Hola @${member.name}, ¿venís?`;
      const sent = await other.request.post(`/api/groups/${id}/messages`, {
        data: { body, mentions: [{ start: 5, end: 6 + member.name.length, userId: memberId }] },
        headers: { ...headers, "Idempotency-Key": crypto.randomUUID() },
      });
      await expect(sent).toBeOK();
      const { message } = await sent.json();
      await expect(row.getByRole("img", { name: "Te mencionaron" })).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(`lista-${theme}.png`) });

      // Adentro del chat, el botón lleva a la mención y después desaparece
      await row.click();
      const jump = page.getByRole("button", { name: "Ir a la mención" });
      await expect(jump).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(`chat-${theme}.png`) });
      await jump.click();
      await expect(page.locator(`#gm-${message.id}`)).toBeInViewport();
      await expect(jump).toBeHidden();

      // Al volver, el grupo ya está leído
      await page.goto("/grupos");
      await expect(row).toBeVisible();
      await expect(row.getByRole("img", { name: /Te mencionaron/ })).toHaveCount(0);
      const list = await (await page.request.get("/api/groups")).json();
      expect(list.find((g: { id: string }) => g.id === id).mentions).toEqual([]);
    } finally {
      await other.close();
    }
  });
}
