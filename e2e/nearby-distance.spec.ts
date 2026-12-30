import { expect, request, test, type Page } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });

type Account = Awaited<ReturnType<typeof createAccount>>;

/** Deja a la cuenta en ese lugar (el servidor lo redondea a la celda) y, si se pide, con la distancia escondida. */
async function place(baseURL: string, account: Account, lat: number, lng: number, showDistance = true) {
  const api = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL } });
  try {
    await expect(await api.post("/api/auth/sign-in/email", { data: { email: account.email, password: account.password } })).toBeOK();
    await expect(await api.put("/api/me/location", { data: { lat, lng } })).toBeOK();
    if (!showDistance) await expect(await api.put("/api/me/privacy", { data: { showDistance } })).toBeOK();
  } finally {
    await api.dispose();
  }
}

const openFilters = async (page: Page) => {
  await page.getByRole("button", { name: /^Filtros/ }).tap();
  return page.getByRole("dialog", { name: "Filtros" });
};

test("sin ubicación, la barrita de distancia está apagada y explica por qué", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Dora Sinlugar"));
  const sheet = await openFilters(page);
  const slider = sheet.getByRole("slider", { name: "Distancia" });
  await expect(slider).toBeDisabled();
  await expect(sheet.getByText("Compartí tu ubicación en Gente para filtrar por distancia.")).toBeVisible();
});

test("la barrita de distancia deja solo a quien está cerca y no muestra a quien escondió la suya", async ({ page, baseURL }) => {
  const tag = Date.now().toString(36);
  const [me, near, hidden, far] = await Promise.all([
    createAccount(baseURL!, `Dora ${tag}`),
    createAccount(baseURL!, `Cerca ${tag}`),
    createAccount(baseURL!, `Escondida ${tag}`),
    createAccount(baseURL!, `Lejos ${tag}`),
  ]);
  // Mi celda está en Caballito; Cerca y Escondida en la misma, Lejos en La Plata (~50 km)
  await place(baseURL!, me, -34.6189, -58.4422);
  await place(baseURL!, near, -34.6189, -58.4422);
  await place(baseURL!, hidden, -34.6189, -58.4422, false);
  await place(baseURL!, far, -34.9214, -57.9545);
  await signIn(page, me);

  const grid = page.locator(".nearby-page .grid");
  const person = (account: Account) => grid.getByRole("link", { name: new RegExp(`^${account.name}(?:,|$)`) });
  await expect(person(near)).toBeVisible();
  await expect(person(hidden)).toBeVisible();
  await expect(person(far)).toBeVisible();

  const sheet = await openFilters(page);
  const slider = sheet.getByRole("slider", { name: "Distancia" });
  await expect(slider).toHaveAttribute("aria-valuetext", "Sin límite");
  await slider.focus();
  await page.keyboard.press("Home");
  await expect(slider).toHaveAttribute("aria-valuetext", "Hasta 1 km");
  await expect(sheet.getByText("Hasta 1 km", { exact: true })).toBeVisible();
  await expect(sheet.getByText("Quien esconde su distancia no aparece con este filtro.")).toBeVisible();

  const asked = page.waitForRequest((r) => r.url().includes("/api/nearby?") && r.url().includes("maxKm=1"));
  await sheet.getByRole("button", { name: "Aplicar" }).tap();
  await asked;
  await expect(page.getByRole("button", { name: /^Filtros/ })).toHaveText("Filtros · 1");
  await expect(person(near)).toBeVisible();
  await expect(person(hidden)).toBeHidden();
  await expect(person(far)).toBeHidden();

  // El filtro queda guardado: al volver a abrir la hoja sigue en 1 km. Llevarla al final es "sin límite".
  const again = await openFilters(page);
  const slider2 = again.getByRole("slider", { name: "Distancia" });
  await expect(slider2).toHaveAttribute("aria-valuetext", "Hasta 1 km");
  await slider2.focus();
  await page.keyboard.press("End");
  await expect(slider2).toHaveAttribute("aria-valuetext", "Sin límite");
  await again.getByRole("button", { name: "Aplicar" }).tap();
  await expect(person(hidden)).toBeVisible();
  await expect(person(far)).toBeVisible();
});

test("con la distancia escondida, la barrita lleva a Configuración", async ({ page, baseURL }) => {
  const me = await createAccount(baseURL!, "Dora Escondida");
  await place(baseURL!, me, -34.6189, -58.4422, false);
  await signIn(page, me);
  const sheet = await openFilters(page);
  await expect(sheet.getByRole("slider", { name: "Distancia" })).toBeDisabled();
  await expect(sheet.getByText(/mostrá la tuya en/)).toBeVisible();
  await expect(sheet.getByRole("link", { name: "Configuración" })).toHaveAttribute("href", "/yo/configuracion");
});

test("el aviso de ubicación vieja se va cuando la app la actualiza sola, aunque sigas en la misma zona", async ({ page, baseURL }) => {
  const me = await createAccount(baseURL!, "Dora Quieta");
  await place(baseURL!, me, -34.6189, -58.4422);
  // El servidor dice que mi ubicación quedó vieja, y el navegador no la puede actualizar sin preguntar
  await page.route("**/api/nearby?*", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), staleLocation: true } });
  });
  await signIn(page, me);
  const notice = page.getByText("Tu ubicación no se actualiza hace más de 12 horas.");
  await expect(notice).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("mortero:ubicacion", { detail: { reorders: false } })));
  await expect(notice).toBeHidden();
});
