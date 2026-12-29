import { expect, test, type Page } from "@playwright/test";
import { createAccount, logIn, uniqueName } from "./fixtures";

// Año Nuevo en "Nadie brinda solo": el 31/12 y el 1/1 en hora de Argentina (UTC-3), con estrellitas que caen y cuatro
// reacciones animadas. El servidor de pruebas no tiene NOCHEBUENA_GROUP_ID: /api/config se completa en el navegador.
const notice = (page: Page) => page.getByRole("region", { name: /^Nadie brinda solo/ });
const NEW_YEAR = ["Brindis", "Destape", "Fuegos artificiales", "Las doce"];

async function withGroup(page: Page, groupId: string) {
  const config = await (await page.request.get("/api/config")).json();
  await page.route("**/api/config", (route) => route.fulfill({ json: { ...config, nochebuenaGroup: groupId } }));
}

async function createGroup(page: Page, baseURL: string, name = "Nadie brinda solo") {
  const res = await page.request.post("/api/groups", { data: { name: uniqueName(name) }, headers: { Origin: baseURL } });
  await expect(res).toBeOK();
  return (await res.json()).id as string;
}

async function openGroup(page: Page, id: string) {
  await page.goto(`/grupos/${id}`);
  await expect(page.getByRole("textbox", { name: /^Mensaje para #/ })).toBeVisible();
}

for (const theme of ["oscuro", "penumbra"]) {
  test(`El aviso vuelve el 31 aunque se haya cerrado en Navidad (${theme}, 375 px)`, async ({ page, baseURL }) => {
    await page.addInitScript((value) => {
      localStorage.setItem("mortero:tema", value);
      localStorage.setItem("qule:aviso-nochebuena-2026", "1");
    }, theme);
    await page.clock.setFixedTime(new Date("2026-12-31T14:59:00Z")); // 11:59 del 31 en Buenos Aires
    await withGroup(page, "grupo-de-las-fiestas");
    const config = page.waitForResponse("**/api/config");
    await logIn(page, await createAccount(baseURL!, "Andrea Año Nuevo"));
    // A la mañana el grupo todavía no se ve: el aviso sale cuando abre, a las 12
    await expect(page.getByRole("button", { name: /^Filtros/ })).toBeVisible();
    await (await config).finished();
    await expect(notice(page)).toBeHidden();
    await page.clock.setFixedTime(new Date("2026-12-31T15:00:00Z"));
    await page.reload();

    await expect(notice(page)).toContainText("brindar a las 12");
    await expect(notice(page).locator(".falling-stars")).toBeAttached();
    await expect(notice(page).getByRole("link", { name: "Entrar al grupo" })).toHaveAttribute("href", "/grupos/grupo-de-las-fiestas");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    await page.screenshot({ path: test.info().outputPath(`aviso-${theme}.png`) });

    await notice(page).getByRole("button", { name: "Cerrar" }).click();
    await expect(notice(page)).toBeHidden();
    await page.reload();
    await expect(page.getByRole("button", { name: /^Filtros/ })).toBeVisible();
    await expect(notice(page)).toBeHidden();
  });

  test(`En el grupo caen estrellitas y se reacciona con las de Año Nuevo (${theme}, 375 px)`, async ({ page, baseURL }) => {
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    await page.clock.setFixedTime(new Date("2027-01-01T03:30:00Z")); // 00:30 del 1 en Buenos Aires
    await logIn(page, await createAccount(baseURL!, "Andrea Año Nuevo"));
    const id = await createGroup(page, baseURL!);
    await withGroup(page, id);
    const sent = await page.request.post(`/api/groups/${id}/messages`, {
      data: { body: "¡Feliz año para todo el grupo!" }, headers: { Origin: baseURL!, "Idempotency-Key": crypto.randomUUID() },
    });
    await expect(sent).toBeOK();
    await openGroup(page, id);

    await expect(page.locator(".chat.anio-nuevo .falling-stars")).toBeAttached();
    await expect(page.locator(".xmas-lights")).toHaveCount(0);
    await expect(page.locator(".topbar .gcard__hat")).toBeInViewport({ ratio: 1 });
    await expect(page.getByText("¡Feliz 2027! ¿Qué le pedís al año?")).toBeVisible();

    const message = page.locator(".gmsg", { hasText: "¡Feliz año para todo el grupo!" });
    await message.press("Enter");
    for (const name of NEW_YEAR) await expect(message.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    await page.screenshot({ path: test.info().outputPath(`selector-${theme}.png`) });

    await message.getByRole("button", { name: "Brindis", exact: true }).click();
    const chip = message.getByRole("button", { name: "Brindis: 1, la tuya" });
    await expect(chip).toBeVisible();
    await page.screenshot({ path: test.info().outputPath(`grupo-${theme}.png`) });

    // Cuando pasan las fiestas ya no se ofrece, pero la que quedó se ve y se puede sacar
    await page.clock.setFixedTime(new Date("2027-01-02T03:00:00Z"));
    await openGroup(page, id);
    await expect(page.locator(".chat.navidad")).toBeVisible();
    await expect(page.locator(".falling-stars")).toHaveCount(0);
    await expect(page.locator(".gcard__hat")).toHaveCount(0);
    await message.press("Enter");
    await expect(message.getByRole("button", { name: "Jaja", exact: true })).toBeVisible();
    for (const name of NEW_YEAR) await expect(message.getByRole("button", { name, exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await chip.click();
    await expect(chip).toHaveCount(0);
  });
}

test("Las estrellitas no salen en otros grupos ni antes del 31", async ({ page, baseURL }) => {
  await page.clock.setFixedTime(new Date("2026-12-31T15:00:00Z"));
  await logIn(page, await createAccount(baseURL!, "Andrea Año Nuevo"));
  const party = await createGroup(page, baseURL!);
  const other = await createGroup(page, baseURL!, "Otro grupo");
  await withGroup(page, party);
  await openGroup(page, party);
  await expect(page.locator(".falling-stars")).toBeAttached();
  await openGroup(page, other);
  await expect(page.locator(".falling-stars")).toHaveCount(0);

  await page.clock.setFixedTime(new Date("2026-12-31T02:59:00Z")); // 23:59 del 30 en Buenos Aires
  await openGroup(page, party);
  await expect(page.locator(".chat.navidad")).toBeVisible();
  await expect(page.locator(".falling-stars")).toHaveCount(0);
});

test("Las de Año Nuevo no se mandan como toque", async ({ page, baseURL }) => {
  const other = await createAccount(baseURL!, "Beto Año Nuevo");
  await logIn(page, other);
  const { user } = await (await page.request.get("/api/me")).json();
  await page.context().clearCookies();
  await logIn(page, await createAccount(baseURL!, "Andrea Año Nuevo"));
  const send = (kind: string) => page.request.post(`/api/users/${user.id}/toques`, { data: { kind }, headers: { Origin: baseURL! } });
  expect((await send("brindis")).status()).toBe(400);
  await expect(await send("fuego")).toBeOK();
});

const care = (page: Page) => page.getByRole("region", { name: "Si salís esta noche" });

for (const theme of ["oscuro", "penumbra"]) {
  test(`Las 12: cuenta regresiva, saludo, y se va solo (${theme}, 375 px)`, async ({ page, baseURL }) => {
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    await page.clock.install({ time: new Date("2027-01-01T02:49:00Z") }); // 23:49 del 31 en Buenos Aires
    await logIn(page, await createAccount(baseURL!, "Andrea Año Nuevo"));
    const id = await createGroup(page, baseURL!);
    await withGroup(page, id);
    await openGroup(page, id);
    const count = page.getByRole("timer");
    await expect(page.locator(".chat.anio-nuevo")).toBeVisible();
    await expect(count).toHaveCount(0);

    await page.clock.pauseAt(new Date("2027-01-01T02:58:55Z"));
    await expect(count).toContainText("Faltan 1:05 para las 12");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    await page.screenshot({ path: test.info().outputPath(`cuenta-${theme}.png`) });
    // Sigue a la vista mientras se escribe, y lo escrito no se pierde a las 12
    const field = page.getByRole("textbox", { name: /^Mensaje para #/ });
    await field.fill("¡Feliz");
    await expect(count).toBeInViewport({ ratio: 1 });

    // Los últimos 10 segundos, en grande y sin tapar lo que se escribe
    const last = page.locator(".midnight-last");
    await page.clock.runFor(54_000); // faltan 11
    await expect(last).toHaveCount(0);
    await page.clock.runFor(1_000);
    await expect(last).toHaveText("10");
    await page.clock.runFor(7_000);
    await expect(last).toHaveText("3");
    await expect(field).toBeFocused();
    await page.screenshot({ path: test.info().outputPath(`ultimos-${theme}.png`) });
    await page.clock.runFor(3_000);
    await expect(last).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: "¡Feliz 2027!" })).toBeVisible();
    await expect(page.locator(".star-shower")).toBeAttached();
    await expect(page.locator(".midnight-party .fireworks")).toBeAttached();
    await expect(page.locator(".midnight-party .mates-toast img")).toHaveCount(2);
    await expect(count).toHaveCount(0);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("¡Feliz");
    await page.screenshot({ path: test.info().outputPath(`las-doce-${theme}.png`) });

    await page.clock.runFor(61_000);
    await expect(page.locator(".midnight-party")).toHaveCount(0);
    await expect(page.locator(".star-shower")).toHaveCount(0);
    await expect(page.locator(".falling-stars")).toBeAttached();
  });

  test(`Cuidados para la noche del 31: de 22 a 8 (${theme}, 375 px)`, async ({ page, baseURL }) => {
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    const at = async (time: string) => {
      await page.clock.setFixedTime(new Date(time));
      await page.reload();
      await expect(page.getByRole("button", { name: /^Filtros/ })).toBeVisible();
    };
    await page.clock.setFixedTime(new Date("2027-01-01T00:59:00Z")); // 21:59 del 31 en Buenos Aires
    await logIn(page, await createAccount(baseURL!, "Andrea Año Nuevo"));
    await expect(page.getByRole("button", { name: /^Filtros/ })).toBeVisible();
    await expect(care(page)).toHaveCount(0);

    await at("2027-01-01T01:00:00Z");
    await expect(care(page).getByText("hasta 72 horas después")).toBeHidden();
    await care(page).getByText("Si salís esta noche, cuidate").click();
    await expect(care(page).getByText("hasta 72 horas después")).toBeVisible();
    await expect(care(page)).toContainText("Si tomaste, no manejes: volvé con alguien que no haya tomado.");
    await expect(care(page).getByRole("link", { name: "Más información" })).toHaveAttribute("href", /^https:\/\/www\.argentina\.gob\.ar\//);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    await page.screenshot({ path: test.info().outputPath(`cuidados-${theme}.png`) });

    await at("2027-01-01T11:00:00Z"); // 8:00 del 1
    await expect(care(page)).toHaveCount(0);

    await at("2027-01-01T05:00:00Z");
    await care(page).getByText("Si salís esta noche, cuidate").click();
    await care(page).getByRole("button", { name: "Cerrar" }).click();
    await at("2027-01-01T05:01:00Z");
    await expect(care(page)).toHaveCount(0);
  });
}

test("Brindis contagia: caen estrellitas con el de otra persona, no con los que ya estaban", async ({ page, browser, baseURL }) => {
  await page.clock.setFixedTime(new Date("2027-01-01T03:30:00Z"));
  await logIn(page, await createAccount(baseURL!, "Andrea Año Nuevo"));
  const id = await createGroup(page, baseURL!);
  const sent = await page.request.post(`/api/groups/${id}/messages`, { data: { body: "Salud" }, headers: { Origin: baseURL! } });
  await expect(sent).toBeOK();
  const messageId = (await sent.json()).message.id as string;

  const other = await browser.newContext({ baseURL });
  try {
    const guest = await other.newPage();
    await logIn(guest, await createAccount(baseURL!, "Beto Año Nuevo"));
    const headers = { Origin: baseURL! };
    await expect(await guest.request.post(`/api/groups/${id}/requests`, { data: {}, headers })).toBeOK();
    const { items } = await (await page.request.get(`/api/groups/${id}/requests`)).json() as { items: { id: string }[] };
    await expect(await page.request.post(`/api/groups/${id}/requests/${items[0].id}/accept`, { headers })).toBeOK();
    const react = async (kind: string) => expect(await guest.request.put(`/api/reactions/group/${messageId}`, { data: { kind }, headers })).toBeOK();
    const message = page.locator(".gmsg", { hasText: "Salud" });

    await openGroup(page, id);
    await page.waitForTimeout(500); // que el socket termine de conectarse
    await react("fuego");
    await expect(message.getByRole("button", { name: /^Fuego: 1/ })).toBeVisible();
    await expect(page.locator(".star-shower")).toHaveCount(0);
    await react("brindis");
    await expect(message.getByRole("button", { name: /^Brindis: 1/ })).toBeVisible();
    await expect(page.locator(".star-shower")).toBeAttached();

    await page.reload();
    await expect(message.getByRole("button", { name: /^Brindis: 1/ })).toBeVisible();
    await expect(page.locator(".star-shower")).toHaveCount(0);
  } finally {
    await other.close();
  }
});

test('La galera va en la foto de "Nadie brinda solo", y en ningún otro grupo', async ({ page, baseURL }) => {
  await page.clock.setFixedTime(new Date("2026-12-31T15:00:00Z"));
  await logIn(page, await createAccount(baseURL!, "Andrea Año Nuevo"));
  const party = await createGroup(page, baseURL!);
  await createGroup(page, baseURL!, "Otro grupo");
  await withGroup(page, party);
  await page.goto("/grupos");
  await expect(page.locator(".gcard", { hasText: "Nadie brinda solo" }).locator(".gcard__hat")).toBeVisible();
  await expect(page.locator(".gcard", { hasText: "Otro grupo" })).toBeVisible();
  await expect(page.locator(".gcard__hat")).toHaveCount(1);
  await page.screenshot({ path: test.info().outputPath("grupos.png") });
  await page.goto(`/grupos/${party}/info`);
  await expect(page.locator(".group-head .gcard__hat")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("info.png") });
});
