import { expect, request, test, type Page } from "@playwright/test";
import { createAccount, logIn, uniqueName } from "./fixtures";

// Nochebuena compartida: el aviso sale el 24 y el 25/12 en hora de Argentina (UTC-3), solo si el servidor tiene el
// grupo (NOCHEBUENA_GROUP_ID). Acá el servidor de pruebas no lo tiene: /api/config se completa en el navegador.
const notice = (page: Page) => page.getByRole("region", { name: /^Nadie brinda solo/ });

async function withGroup(page: Page, groupId: string | null) {
  await page.route("**/api/config", async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), nochebuenaGroup: groupId } });
  });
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

test("El 26/12 se agradece en Gente, y al cerrarlo no vuelve", async ({ page, baseURL }) => {
  await page.clock.setFixedTime(new Date("2026-12-26T15:00:00Z"));
  await withGroup(page, "grupo-de-nochebuena");
  await logIn(page, await createAccount(baseURL!, "Andrea Nochebuena"));
  const thanks = page.getByRole("region", { name: "Gracias por no dejar a nadie brindando solo" });
  await expect(thanks).toContainText("vuelve el 31 de diciembre");
  await thanks.getByRole("button", { name: "Cerrar" }).click();
  await expect(thanks).toBeHidden();
  await page.reload();
  await expect(page.getByRole("button", { name: /^Filtros/ })).toBeVisible();
  await expect(thanks).toBeHidden();
});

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
    await route.fulfill({ response: r, json: { ...(await r.json()), resting: { back: "2026-12-31" } } });
  });
  await page.goto(`/grupos/${id}`);
  await expect(page.getByText("¡Gracias por participar!")).toBeVisible();
  await expect(page.getByText("Vuelve el 31 de diciembre")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pedir ingreso" })).toHaveCount(0);
});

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
  await page.clock.setFixedTime(new Date("2027-01-07T03:00:00Z"));
  await page.reload();
  await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeVisible();
  await expect(page.locator(".wordmark__hat")).toHaveCount(0);
});
