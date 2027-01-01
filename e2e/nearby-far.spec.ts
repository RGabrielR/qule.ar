import { expect, test, type Page } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });

const TOTAL = 900;

/** Una grilla larga de mentira: crear cientos de cuentas tardaría minutos. */
async function longGrid(page: Page, realId: string) {
  const asked: number[] = [];
  await page.route((url) => url.pathname === "/api/nearby", (route) => {
    const url = new URL(route.request().url());
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const limit = Number(url.searchParams.get("limit") ?? 60);
    asked.push(offset);
    const people = Array.from({ length: Math.max(0, Math.min(limit, TOTAL - offset)) }, (_, i) => ({
      id: `p${offset + i}`, name: `Persona ${offset + i}`, age: 30, photo: null, blur: false, photoAi: null, online: false, recent: false,
      favorite: false, distance: `${offset + i} km`, paraYa: null,
    }));
    const next = offset + people.length;
    return route.fulfill({ json: { people, nextOffset: next < TOTAL ? next : null, hasLocation: true } });
  });
  await page.route((url) => /^\/api\/users\/p\d+$/.test(url.pathname), async (route) => {
    const response = await route.fetch({ url: new URL(`/api/users/${realId}`, route.request().url()).href });
    const id = new URL(route.request().url()).pathname.split("/").pop()!;
    await route.fulfill({ response, json: { ...(await response.json()), id, displayName: `Persona ${id.slice(1)}` } });
  });
  return asked;
}

const top = (page: Page) => page.locator(".nearby-page").evaluate((el) => el.scrollTop);

async function goFar(page: Page, pages: number) {
  for (let i = 1; i < pages; i++) {
    const before = await page.locator(".nearby-page .tile").count();
    await page.getByRole("button", { name: "Ver más" }).click();
    await expect.poll(() => page.locator(".nearby-page .tile").count()).toBeGreaterThan(before);
  }
}

for (const c of [
  { name: "enseguida", pages: 8, wait: 0 },
  { name: "después de tres minutos", pages: 8, wait: 180_000 },
  { name: "muy lejos, después de tres minutos", pages: 14, wait: 180_000 },
]) {
  test(`Gente: al volver de un perfil lejano sigue en el mismo lugar (${c.name})`, async ({ page, baseURL, context }) => {
    test.setTimeout(90_000);
    const viewer = await createAccount(baseURL!, "Mira Lejos");
    const other = await createAccount(baseURL!, "Está Lejos");
    await page.addInitScript(() => localStorage.setItem("mortero:avisos-oculto", String(Date.now())));
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: -34.6, longitude: -58.4 });
    await page.clock.install();
    await signIn(page, viewer);
    await page.request.put("/api/me/location", { headers: { Origin: baseURL! }, data: { lat: -34.6, lng: -58.4 } });
    const users = await (await page.request.get("/api/nearby")).json();
    const realId = users.people.find((p: { name: string }) => p.name === other.name).id;
    await longGrid(page, realId);
    await page.goto("/cerca");
    await expect(page.getByRole("link", { name: /^Persona 0,/ })).toBeVisible();
    await goFar(page, c.pages);
    const last = page.locator(".nearby-page .tile").nth(-5);
    await last.scrollIntoViewIfNeeded();
    const before = await top(page);
    const name = (await last.getAttribute("aria-label"))!;
    await last.click();
    await expect(page).toHaveURL(/\/perfil\/p\d+$/);
    await expect(page.locator(".profile__photo h1")).toBeVisible();
    if (c.wait) await page.clock.fastForward(c.wait);
    await page.getByRole("button", { name: "Volver" }).click();
    await expect(page.getByRole("link", { name, exact: true })).toBeInViewport();
    await page.waitForTimeout(1500);
    expect(Math.abs((await top(page)) - before)).toBeLessThan(80);
    await expect(page.getByRole("link", { name, exact: true })).toBeInViewport();
  });
}

async function openFar(page: Page, baseURL: string, pages: number) {
  const viewer = await createAccount(baseURL, "Mira Lejos");
  await createAccount(baseURL, "Está Lejos");
  await page.addInitScript(() => localStorage.setItem("mortero:avisos-oculto", String(Date.now())));
  await signIn(page, viewer);
  const { people } = await (await page.request.get("/api/nearby")).json();
  const asked = await longGrid(page, people[0].id);
  await page.goto("/cerca");
  await expect(page.getByRole("link", { name: /^Persona 0,/ })).toBeVisible();
  await goFar(page, pages);
  const last = page.locator(".nearby-page .tile").nth(-5);
  await last.scrollIntoViewIfNeeded();
  return { asked, last, before: await top(page), name: (await last.getAttribute("aria-label"))! };
}

test("Gente: vuelve al mismo lugar aunque el celular haya recargado la app en el perfil", async ({ page, baseURL }) => {
  const { last, name, before } = await openFar(page, baseURL!, 8);
  await last.click();
  await expect(page.locator(".profile__photo h1")).toBeVisible();
  await page.reload();
  await expect(page.locator(".profile__photo h1")).toBeVisible();
  await page.getByRole("button", { name: "Volver" }).click();
  await expect(page.getByRole("link", { name, exact: true })).toBeInViewport();
  expect(Math.abs((await top(page)) - before)).toBeLessThan(80);
});

test("Gente: si falla Ver más, lo que ya se veía queda en su lugar", async ({ page, baseURL }) => {
  const { name, before } = await openFar(page, baseURL!, 4);
  await page.route((url) => url.pathname === "/api/nearby", (route) => route.abort());
  await page.getByRole("button", { name: "Ver más" }).click();
  await page.waitForTimeout(500);
  await expect(page.getByRole("link", { name, exact: true })).toBeAttached();
  expect(await top(page)).toBeGreaterThanOrEqual(before - 80);
  const error = page.getByRole("alert").filter({ hasText: "No pudimos traer más gente" });
  await expect(error).toBeInViewport();
  // Con señal de nuevo, sigue desde ahí
  await page.unroute((url) => url.pathname === "/api/nearby");
  await longGrid(page, "nadie");
  await page.getByRole("button", { name: "Ver más" }).click();
  await expect(page.getByRole("link", { name: /^Persona 240,/ })).toBeAttached();
  await expect(error).toHaveCount(0);
});
