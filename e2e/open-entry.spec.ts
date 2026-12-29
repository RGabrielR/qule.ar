import { expect, test, type Page } from "@playwright/test";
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

/** Un grupo con una invitación para Sol. Pedir entrar la acepta en el servidor, sin esperar y sin avisarle a Sol por el
 *  socket: lo mismo que el ingreso directo, que el servidor de pruebas no tiene porque no está en esas fechas. */
async function invited(page: Page, owner: Page, baseURL: string) {
  await signIn(owner, await createAccount(baseURL, "Dueña Fiestas"));
  const headers = { Origin: baseURL };
  const name = uniqueName("Nadie brinda solo");
  const { id } = await (await owner.request.post("/api/groups", { data: { name }, headers })).json();
  await expect(await owner.request.post(`/api/groups/${id}/messages`, { data: { body: "Hola" }, headers })).toBeOK();
  await signIn(page, await createAccount(baseURL, "Sol Invitada"));
  const { user } = await (await page.request.get("/api/me")).json();
  await expect(await owner.request.post(`/api/groups/${id}/invites`, { data: { userId: user.id }, headers })).toBeOK();
  return { id: id as string, name };
}

test("Al entrar desde la vista previa, el grupo ya está en Mis grupos", async ({ page, browser, baseURL }) => {
  const owner = await browser.newPage({ baseURL });
  try {
    const { id } = await invited(page, owner, baseURL!);
    await page.route(`**/api/groups/${id}`, async (route) => {
      const res = await route.fetch();
      const info = await res.json();
      await route.fulfill({ response: res, json: { ...info, openEntry: !info.role } });
    });
    // Como quien toca el aviso: pasa por Grupos, abre la vista previa, entra y vuelve enseguida
    await page.getByRole("link", { name: /^Grupos/ }).click();
    await expect(page.locator(`a[href="/grupos/general"]`).first()).toBeVisible();
    await page.evaluate((path) => { history.pushState({ idx: 1 }, "", path); dispatchEvent(new PopStateEvent("popstate", { state: { idx: 1 } })); }, `/grupos/${id}`);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await expect(page.getByRole("textbox", { name: /^Mensaje para #/ })).toBeVisible();
    await page.getByRole("button", { name: "Volver a Grupos" }).click();
    await expect(page.locator(`a[href="/grupos/${id}"]`)).toBeVisible({ timeout: 3_000 });
  } finally {
    await owner.close();
  }
});

test("Al entrar desde la bienvenida, el grupo ya está en Mis grupos", async ({ page, browser, baseURL }) => {
  const owner = await browser.newPage({ baseURL });
  try {
    const { id, name } = await invited(page, owner, baseURL!);
    await page.route(/\/api\/groups\/all\?activos=1/, async (route) => {
      const res = await route.fetch({ url: `${route.request().url()}&q=${encodeURIComponent(name)}` });
      const { groups, ...rest } = await res.json();
      await route.fulfill({ response: res, json: { ...rest, groups: groups.map((g: { role: string | null }) => ({ ...g, openEntry: !g.role })) } });
    });
    await page.goto("/empezar");
    await page.getByRole("button", { name: "Ahora no" }).click();
    await page.getByRole("button", { name: "Ahora no" }).click();
    const row = page.getByRole("listitem").filter({ hasText: name });
    await row.getByRole("button", { name: "Entrar", exact: true }).click();
    await expect(row.getByRole("link", { name: "Abrir" })).toHaveAttribute("href", `/grupos/${id}`);
    await page.getByRole("link", { name: "Ver quién está" }).click();
    await page.getByRole("link", { name: /^Grupos/ }).click();
    await expect(page.locator(`a[href="/grupos/${id}"]`)).toBeVisible({ timeout: 3_000 });
  } finally {
    await owner.close();
  }
});

for (const theme of ["oscuro", "penumbra"]) {
  test(`Quien administra corta el ingreso directo desde el menú del chat (${theme}, 375 px)`, async ({ page, baseURL }) => {
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    await signIn(page, await createAccount(baseURL!, "Dueña Fiestas"));
    const created = await page.request.post("/api/groups", { data: { name: uniqueName("Nadie brinda solo") }, headers: { Origin: baseURL! } });
    const { id } = await created.json();
    // Los permisos y las fechas los prueba el API (open-entry.test.ts)
    let paused = false;
    await page.route(`**/api/groups/${id}`, async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...(await res.json()), directEntry: paused ? "paused" : "open" } });
    });
    await page.route(`**/api/groups/${id}/direct-entry`, async (route) => {
      paused = route.request().postDataJSON().paused;
      await route.fulfill({ json: { paused } });
    });
    await page.goto(`/grupos/${id}`);
    const menu = page.getByRole("button", { name: "Opciones del grupo" });
    await menu.click();
    await page.screenshot({ path: test.info().outputPath(`menu-${theme}.png`) });
    await page.getByRole("button", { name: "Cerrar ingreso directo" }).click();
    await expect(page.getByText("Ingreso directo cerrado. Ahora se entra con solicitud.")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    await page.screenshot({ path: test.info().outputPath(`cerrado-${theme}.png`) });
    await menu.click();
    await page.getByRole("button", { name: "Reabrir ingreso directo" }).click();
    await expect(page.getByText("Ingreso directo abierto. Se entra sin esperar.")).toBeVisible();
    expect(paused).toBe(false);
  });
}
