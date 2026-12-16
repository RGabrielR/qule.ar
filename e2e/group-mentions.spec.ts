import { expect, test } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

for (const theme of ["oscuro", "penumbra"]) {
  test(`menciones de grupo en ${theme}`, async ({ page, browser, baseURL }) => {
    const headers = { Origin: baseURL! };
    const owner = await createAccount(baseURL!, "Val Menciones");
    const member = await createAccount(baseURL!, "Álex Menciones");
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    await signIn(page, owner);
    const name = uniqueName("Grupo de menciones");
    const created = await page.request.post("/api/groups", { data: { name }, headers });
    await expect(created).toBeOK();
    const { id } = await created.json();
    if (theme === "penumbra") {
      const rules = { intervalSeconds: 8, burst: 1, rotationWindow: 20, rotationMax: 10, newAccountHours: 0, maxQueued: 3 };
      await expect(await page.request.patch(`/api/groups/${id}`, { data: { rules }, headers })).toBeOK();
    }
    const other = await browser.newPage({ baseURL });
    try {
      await signIn(other, member);
      const search = `/api/groups/${id}/mention-candidates?q=%C3%81lex`;
      expect((await other.request.get(search)).status()).toBe(403);
      const applied = await other.request.post(`/api/groups/${id}/requests`, { data: {}, headers });
      await expect(applied).toBeOK();
      const { id: requestId } = await applied.json();
      await expect(await page.request.post(`/api/groups/${id}/requests/${requestId}/accept`, { headers })).toBeOK();
      await other.goto(`/grupos/${id}`);
      await page.goto(`/grupos/${id}`);
      expect(await page.locator("html").getAttribute("data-theme")).toBe(theme === "penumbra" ? theme : null);

      const input = page.getByRole("textbox", { name: `Mensaje para #${name}` });
      await input.fill("  Hola @alex men");
      const list = page.getByRole("listbox", { name: "Integrantes para mencionar" });
      const option = list.getByRole("option", { name: member.name });
      await expect(option).toBeVisible();
      const bounds = await list.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(375);
      if (theme === "penumbra") await option.click();
      else await input.press("Enter");
      await expect(input).toHaveValue(`  Hola @${member.name} `);
      await expect(input).toBeFocused();
      await input.evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(0, 0));
      await page.keyboard.insertText("Ey ");
      await input.evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(field.value.length, field.value.length));
      await page.keyboard.insertText("¿todo bien?");
      await input.press("Enter");

      const mention = other.getByRole("link", { name: `@${member.name}`, exact: true });
      await expect(mention).toBeVisible();
      await expect(mention.locator("..")).toHaveText(`Ey   Hola @${member.name} ¿todo bien?`);
      await other.reload();
      await expect(mention).toBeVisible();
      const history = await other.request.get(`/api/groups/${id}/messages`);
      const { messages } = await history.json();
      expect(messages[0].mentions).toEqual([{ start: 10, end: 11 + member.name.length }]);
      expect(messages[0].editableMentions).toBeUndefined();
      const { user: { id: memberId } } = await (await other.request.get("/api/me")).json();
      const mentionPath = `/grupos/${id}/menciones/${messages[0].id}/10`;
      await expect(mention).toHaveAttribute("href", mentionPath);

      await input.fill("Correo correo@Álex");
      await expect(list).toBeHidden();

      if (theme === "penumbra") {
        await input.fill("@alex");
        await option.click();
        await page.keyboard.insertText("en cola");
        await page.getByRole("button", { name: "Mandar", exact: true }).click();
        const queued = page.locator(".queued").filter({ hasText: "en cola" });
        await expect(queued.locator(".group-mention")).toHaveText(`@${member.name}`);
        await expect(other.getByText("en cola", { exact: false })).toHaveCount(0);
        await queued.getByRole("button", { name: "Editar" }).click();
        await input.focus();
        await input.evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(field.value.length, field.value.length));
        await page.keyboard.insertText(" editado");
        await input.press("Enter");
        await expect(queued).toContainText("en cola editado");
        await expect(other.locator(".gmsg__body").filter({ hasText: "en cola editado" }).locator(".group-mention"))
          .toHaveText(`@${member.name}`, { timeout: 15_000 });
      }
      if (theme === "oscuro") {
        await input.fill("@tod");
        await list.getByRole("option", { name: "@todos", exact: true }).click();
        await expect(input).toHaveValue("@todos ");
        await input.press("Enter");
        const everyone = other.locator(".group-mention").filter({ hasText: "@todos" });
        await expect(everyone).toBeVisible();
        await expect(other.getByRole("link", { name: "@todos", exact: true })).toHaveCount(0);
      }

      const link = page.getByRole("link", { name: `@${member.name}`, exact: true }).first();
      await link.click();
      await expect(page).toHaveURL(`/perfil/${memberId}`);
      await expect(page.getByRole("heading", { name: member.name, exact: true })).toBeVisible();

      await expect(await page.request.post("/api/blocks", { headers, data: { userId: memberId } })).toBeOK();
      const resolved = await page.request.get(`/api/groups/${id}/messages/${messages[0].id}/mentions/10`);
      expect(resolved.status()).toBe(404);
    } finally {
      await other.close();
    }
  });
}
