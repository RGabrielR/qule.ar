import { expect, test } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

test.use({ hasTouch: true, isMobile: true });

// En iPhone, tocar una sugerencia le saca el foco al campo antes del click. La prueba lo imita con un blur.
test("en el celu, tocar una sugerencia deja la mención aunque el campo pierda el foco", async ({ page, browser, baseURL }) => {
  const headers = { Origin: baseURL! };
  const owner = await createAccount(baseURL!, "Val Toque");
  const member = await createAccount(baseURL!, "Álex Toque");
  await signIn(page, owner);
  const name = uniqueName("Grupo de toques");
  const created = await page.request.post("/api/groups", { data: { name }, headers });
  const { id } = await created.json();
  const other = await browser.newPage({ baseURL });
  try {
    await signIn(other, member);
    const applied = await other.request.post(`/api/groups/${id}/requests`, { data: {}, headers });
    const { id: requestId } = await applied.json();
    await expect(await page.request.post(`/api/groups/${id}/requests/${requestId}/accept`, { headers })).toBeOK();
    await page.goto(`/grupos/${id}`);
    const input = page.getByRole("textbox", { name: `Mensaje para #${name}` });
    await input.tap();
    await page.keyboard.insertText("Hola @alex");
    const option = page.getByRole("listbox", { name: "Integrantes para mencionar" }).getByRole("option", { name: member.name });
    await expect(option).toBeVisible();
    await input.evaluate((field: HTMLTextAreaElement) => field.blur());
    await option.tap();
    await expect(input).toHaveValue(`Hola @${member.name} `);
    await expect(input).toBeFocused();

    await page.keyboard.insertText("y @ale");
    await expect(option).toBeVisible();
    await input.evaluate((field: HTMLTextAreaElement) => field.blur());
    await expect(option).toBeHidden();
  } finally {
    await other.close();
  }
});
