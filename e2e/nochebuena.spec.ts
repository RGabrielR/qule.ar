import { expect, request, test, type Page } from "@playwright/test";
import { createAccount, logIn, uniqueName } from "./fixtures";

// Nochebuena compartida: el aviso sale el 24 y el 25/12 en hora de Argentina (UTC-3), solo si el servidor tiene el
// grupo (NOCHEBUENA_GROUP_ID). Acá el servidor de pruebas no lo tiene: /api/config se completa en el navegador.
const notice = (page: Page) => page.getByRole("region", { name: /^Nadie brinda solo/ });

async function withGroup(page: Page, groupId: string | null) {
  // Se pide una sola vez, antes: pedirla dentro de la ruta fallaba si la página navegaba en el medio
  const config = await (await page.request.get("/api/config")).json();
  await page.route("**/api/config", (route) => route.fulfill({ json: { ...config, nochebuenaGroup: groupId } }));
}

test("El aviso de Nochebuena lleva al grupo y al cerrarlo no vuelve", async ({ page, baseURL }) => {
  await page.clock.setFixedTime(new Date("2026-12-24T03:00:00Z")); // 00:00 del 24 en Buenos Aires
  await withGroup(page, "grupo-de-nochebuena");
  await logIn(page, await createAccount(baseURL!, "Andrea Nochebuena"));

  await expect(notice(page)).toBeVisible();
  await expect(notice(page).getByRole("link", { name: "Entrar al grupo" })).toHaveAttribute("href", "/grupos/grupo-de-nochebuena");
  await notice(page).getByRole("button", { name: "Cerrar" }).click();
  await expect(notice(page)).toBeHidden();
  await page.reload();
  await expect(page.getByRole("button", { name: /^Filtros/ })).toBeVisible();
  // Gente aparece antes que la respuesta que trae el aviso: sin esperarla, la prueba terminaba con el pedido en vuelo
  await page.waitForLoadState("networkidle");
  await expect(notice(page)).toBeHidden();
});

for (const [when, time, group] of [
  ["la noche del 23/12 en Argentina", "2026-12-24T02:59:00Z", "grupo-de-nochebuena"],
  ["el 26/12", "2026-12-26T03:00:00Z", "grupo-de-nochebuena"],
  ["si el servidor no tiene el grupo", "2026-12-24T15:00:00Z", null],
] as const) {
  test(`El aviso de Nochebuena no aparece ${when}`, async ({ page, baseURL }) => {
    await page.clock.setFixedTime(new Date(time));
    await withGroup(page, group);
    await logIn(page, await createAccount(baseURL!, "Andrea Nochebuena"));
    await expect(page.getByRole("button", { name: /^Filtros/ })).toBeVisible();
    await expect(notice(page)).toBeHidden();
  });
}

test("Mientras descansa, el grupo agradece en vez de dejar entrar", async ({ page, baseURL }) => {
  await page.clock.setFixedTime(new Date("2026-12-26T15:00:00Z"));
  await logIn(page, await createAccount(baseURL!, "Andrea Nochebuena"));
  const owner = await createAccount(baseURL!, "Dueña Nochebuena");
  const api = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  await expect(await api.post("/api/auth/sign-in/email", { data: { email: owner.email, password: owner.password } })).toBeOK();
  const res = await api.post("/api/groups", { data: { name: uniqueName("Nadie brinda solo") } });
  await expect(res).toBeOK();
  const id = (await res.json()).id as string;
  await api.dispose();
  // El servidor de pruebas no tiene el grupo: el descanso se completa en el navegador
  await page.route(`**/api/groups/${id}`, async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, json: { ...(await r.json()), resting: { back: "2026-12-31T15:00:00.000Z" } } });
  });
  await page.goto(`/grupos/${id}`);
  await expect(page.getByText("¡Gracias por participar!")).toBeVisible();
  await expect(page.getByText("Vuelve el 31 de diciembre a las 12")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pedir ingreso" })).toHaveCount(0);
});

for (const theme of ["oscuro", "penumbra"]) {
  test(`Dos horas antes de vaciarse el chat lo avisa, y después descansa también para quien es parte (${theme})`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.clock.install({ time: new Date("2026-12-26T17:59:00Z") }); // 14:59 en Buenos Aires
    await page.addInitScript((t) => {
      localStorage.setItem("mortero:tema", t);
      localStorage.setItem("mortero:avisos-oculto", String(Date.now()));
    }, theme);
    await logIn(page, await createAccount(baseURL!, "Andrea Nochebuena"));
    const res = await page.request.post("/api/groups", { data: { name: uniqueName("Nadie brinda solo") }, headers: { Origin: baseURL! } });
    await expect(res).toBeOK();
    const id = (await res.json()).id as string;
    // Otra persona adentro, así el grupo no se cierra cuando se va la dueña
    const guest = await createAccount(baseURL!, "Sol Invitada");
    const guestApi = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
    await expect(await guestApi.post("/api/auth/sign-in/email", { data: { email: guest.email, password: guest.password } })).toBeOK();
    const asked = await guestApi.post(`/api/groups/${id}/requests`, { data: {} });
    await expect(asked).toBeOK();
    const requestId = (await asked.json()).id as string;
    await guestApi.dispose();
    await expect(await page.request.post(`/api/groups/${id}/requests/${requestId}/accept`, { headers: { Origin: baseURL! } })).toBeOK();
    let resting = false;
    const back = "2026-12-31T15:00:00.000Z";
    await page.route(`**/api/groups/${id}`, async (route) => {
      const r = await route.fetch();
      await route.fulfill({ response: r, json: { ...(await r.json()), resting: resting ? { back } : null, closing: resting ? null : { at: "2026-12-26T20:00:00.000Z", back } } });
    });
    await page.goto(`/grupos/${id}`);
    await expect(page.getByRole("log", { name: "Mensajes del grupo" })).toBeVisible();
    const notice = page.getByRole("region", { name: "A las 17 se vacía el grupo" });
    await expect(notice).toHaveCount(0);
    await page.clock.runFor(61_000);
    await expect(notice).toContainText("vuelve el 31 de diciembre a las 12");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    await page.screenshot({ path: test.info().outputPath(`aviso-${theme}.png`), animations: "disabled" });

    resting = true;
    await page.reload();
    await expect(page.getByText("ya sos parte: no hace falta que vuelvas a entrar")).toBeVisible();
    await expect(page.getByRole("log", { name: "Mensajes del grupo" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Pedir ingreso" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Reportar este grupo" })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    await page.screenshot({ path: test.info().outputPath(`descanso-${theme}.png`), animations: "disabled" });

    // Sin chat ni menú, desde acá se silencia y se sale
    await page.getByRole("button", { name: "Silenciar notificaciones" }).click();
    await expect(page.getByRole("button", { name: "Reactivar notificaciones" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("button", { name: "Reactivar notificaciones" })).toBeVisible();
    await page.getByRole("button", { name: "Salir del grupo" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Vuelve el 31 de diciembre a las 12: hasta entonces no vas a poder entrar de nuevo.");
    await page.screenshot({ path: test.info().outputPath(`salir-${theme}.png`), animations: "disabled" });
    await dialog.getByRole("button", { name: "Cancelar" }).click();
    await page.getByRole("button", { name: "Salir del grupo" }).click();
    await dialog.getByRole("button", { name: "Salir", exact: true }).click();
    await expect(page.getByText("desde ahí entrás sin esperar")).toBeVisible();
    await expect(page.getByRole("button", { name: "Salir del grupo" })).toHaveCount(0);
  });
}

test("Solo el grupo de Nochebuena se ve con colores de Navidad, y solo en las fiestas", async ({ page, baseURL }) => {
  await page.clock.setFixedTime(new Date("2026-12-24T23:00:00Z"));
  await logIn(page, await createAccount(baseURL!, "Andrea Nochebuena"));
  const create = async (name: string) => {
    const res = await page.request.post("/api/groups", { data: { name: uniqueName(name) }, headers: { Origin: baseURL! } });
    await expect(res).toBeOK();
    return (await res.json()).id as string;
  };
  const xmas = await create("Nadie brinda solo");
  const other = await create("Otro grupo");
  await withGroup(page, xmas);

  await page.goto(`/grupos/${xmas}`);
  await expect(page.locator(".chat.navidad .xmas-lights")).toBeVisible();
  await page.goto(`/grupos/${other}`);
  await expect(page.getByRole("textbox", { name: /^Mensaje para #/ })).toBeVisible();
  await expect(page.locator(".chat.navidad")).toHaveCount(0);

  await page.clock.setFixedTime(new Date("2027-01-10T15:00:00Z"));
  await page.goto(`/grupos/${xmas}`);
  await expect(page.getByRole("textbox", { name: /^Mensaje para #/ })).toBeVisible();
  await expect(page.locator(".chat.navidad")).toHaveCount(0);
});

test("El nombre lleva gorro de Papá Noel del 20/12 al 6/1", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-20T03:00:00Z"));
  await page.goto("/");
  await expect(page.locator(".wordmark__hat")).toBeVisible();
  const christmasHat = await page.locator(".wordmark__hat").getAttribute("src");
  // El 31 y el 1, una galera
  await page.clock.setFixedTime(new Date("2026-12-31T03:00:00Z"));
  await page.reload();
  await expect(page.locator(".wordmark__hat")).toBeVisible();
  expect(await page.locator(".wordmark__hat").getAttribute("src")).not.toBe(christmasHat);
  await page.screenshot({ path: test.info().outputPath("galera.png") });
  await page.clock.setFixedTime(new Date("2027-01-02T03:00:00Z"));
  await page.reload();
  await expect(page.locator(".wordmark__hat")).toHaveAttribute("src", christmasHat!);
  await page.clock.setFixedTime(new Date("2027-01-07T03:00:00Z"));
  await page.reload();
  await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeVisible();
  await expect(page.locator(".wordmark__hat")).toHaveCount(0);
});
