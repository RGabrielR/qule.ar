import { expect, test } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

// Ingreso directo a "Nadie brinda solo". Los días y a quién le toca los decide el servidor (apps/api/src/open-entry.test.ts):
// acá la vista previa ofrece entrar, y al pedirlo la persona queda adentro del grupo de verdad.
for (const theme of ["oscuro", "penumbra"]) {
  test(`Entrar sin esperar desde la vista previa (${theme}, 375 px)`, async ({ page, browser, baseURL }) => {
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    const headers = { Origin: baseURL! };
    const owner = await browser.newPage({ baseURL });
    try {
      await signIn(owner, await createAccount(baseURL!, "Dueña Fiestas"));
      const created = await owner.request.post("/api/groups", { data: { name: uniqueName("Nadie brinda solo") }, headers });
      await expect(created).toBeOK();
      const { id } = await created.json();

      await signIn(page, await createAccount(baseURL!, "Sol Invitada"));
      await page.route(`**/api/groups/${id}`, async (route) => {
        const res = await route.fetch();
        const info = await res.json();
        await route.fulfill({ response: res, json: { ...info, openEntry: !info.role } });
      });
      // El servidor de pruebas no está en esas fechas: la dueña acepta la solicitud y se responde como el ingreso directo
      await page.route(`**/api/groups/${id}/requests`, async (route) => {
        const asked = await route.fetch();
        const { id: request } = await asked.json();
        await expect(await owner.request.post(`/api/groups/${id}/requests/${request}/accept`, { headers })).toBeOK();
        await route.fulfill({ json: { joined: true } });
      });

      await page.goto(`/grupos/${id}`);
      await expect(page.getByText("Hoy la puerta está abierta: entrás sin esperar.")).toBeVisible();
      await expect(page.getByRole("button", { name: "Pedir ingreso" })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
      await page.screenshot({ path: test.info().outputPath(`entrar-${theme}.png`) });

      await page.getByRole("button", { name: "Entrar", exact: true }).click();
      await expect(page.getByRole("textbox", { name: /^Mensaje para #/ })).toBeVisible();
    } finally {
      await owner.close();
    }
  });
}

test("Si no se puede entrar, lo dice y deja reintentar", async ({ page, browser, baseURL }) => {
  const owner = await browser.newPage({ baseURL });
  try {
    await signIn(owner, await createAccount(baseURL!, "Dueña Fiestas"));
    const created = await owner.request.post("/api/groups", { data: { name: uniqueName("Nadie brinda solo") }, headers: { Origin: baseURL! } });
    const { id } = await created.json();
    await signIn(page, await createAccount(baseURL!, "Sol Invitada"));
    await page.route(`**/api/groups/${id}`, async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...(await res.json()), openEntry: true } });
    });
    await page.route(`**/api/groups/${id}/requests`, (route) =>
      route.fulfill({ status: 403, json: { error: "Este grupo está en revisión. Probá más adelante." } }));
    await page.goto(`/grupos/${id}`);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("Este grupo está en revisión");
    await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeEnabled();
  } finally {
    await owner.close();
  }
});
