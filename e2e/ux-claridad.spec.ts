import { expect, request, test, type Page } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

// Botones que se entienden sin adivinar, a 375 px y en los dos temas
test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });

type Account = Awaited<ReturnType<typeof createAccount>>;

async function login(baseURL: string, account: Account) {
  const api = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL } });
  await expect(await api.post("/api/auth/sign-in/email", { data: { email: account.email, password: account.password } })).toBeOK();
  const me = await (await api.get("/api/me")).json();
  return { api, id: me.user.id as string };
}

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

for (const theme of ["oscuro", "penumbra"]) {
  test(`toque y favorito dicen qué son; pedir ingreso va a todo el ancho (${theme})`, async ({ page, baseURL }) => {
    const viewer = await createAccount(baseURL!, "Mira Botones");
    const other = await createAccount(baseURL!, "Otro Botones");
    const owner = await createAccount(baseURL!, "Dueña Botones");
    const o = await login(baseURL!, other);
    const d = await login(baseURL!, owner);
    const group = await (await d.api.post("/api/groups", { data: { name: `Mates ${Date.now()}` } })).json();
    await Promise.all([o.api.dispose(), d.api.dispose()]);
    await page.addInitScript((t) => {
      localStorage.setItem("mortero:tema", t);
      localStorage.setItem("mortero:avisos-oculto", String(Date.now()));
    }, theme);
    await signIn(page, viewer);

    await page.goto(`/perfil/${o.id}`);
    const toque = page.getByRole("button", { name: "Mandar un toque" });
    const fav = page.getByRole("button", { name: "Agregar a favoritos" });
    await expect(toque).toHaveText("Toque");
    await expect(fav).toHaveText("Favorito");
    const [send, t, f] = await Promise.all([page.getByRole("button", { name: "Mandar mensaje" }).boundingBox(), toque.boundingBox(), fav.boundingBox()]);
    expect(send!.width).toBeGreaterThan(150);
    expect(t!.height).toBe(send!.height);
    expect(f!.x).toBeGreaterThanOrEqual(t!.x + t!.width);
    expect(await noSideScroll(page)).toBe(375);
    await page.screenshot({ path: test.info().outputPath(`perfil-${theme}.png`), animations: "disabled" });

    await page.goto(`/grupos/${group.id}`);
    const ask = page.getByRole("button", { name: "Pedir ingreso" });
    await expect(ask).toBeVisible();
    const [box, card] = await Promise.all([ask.boundingBox(), page.locator(".preview__request").boundingBox()]);
    expect(box!.width).toBe(card!.width);
    expect(box!.height).toBe(46);
    await page.screenshot({ path: test.info().outputPath(`grupo-${theme}.png`), animations: "disabled" });
  });
}

test("el aviso de confirmar el mail no corta el mail ni aprieta los botones", async ({ page, baseURL }) => {
  const viewer = await createAccount(baseURL!, "Mira Mail");
  await page.addInitScript(() => localStorage.setItem("mortero:avisos-oculto", String(Date.now())));
  // El aviso es para cuentas anteriores al requisito de confirmar: acá se completa en el navegador
  await page.route("**/api/me", async (route) => {
    const res = await route.fetch();
    const me = await res.json();
    await route.fulfill({ response: res, json: { ...me, user: { ...me.user, emailVerified: false, listed: true } } });
  });
  await signIn(page, viewer);
  await page.goto("/yo");
  const banner = page.getByRole("region", { name: "Confirmar mail" });
  await expect(banner).toBeVisible();
  const address = banner.locator(".verify-email__address");
  await expect(address).toHaveText(viewer.email);
  // En un solo renglón, con "…" si no entra
  expect(await address.evaluate((el) => el.getClientRects().length)).toBe(1);
  const [send, later] = [banner.getByRole("button", { name: "Mandame el link" }), banner.getByRole("button", { name: "Ahora no" })];
  const [s, l, text] = await Promise.all([send.boundingBox(), later.boundingBox(), banner.locator(".notify-banner__text").boundingBox()]);
  expect(s!.y).toBeGreaterThanOrEqual(text!.y + text!.height);
  expect(s!.y).toBe(l!.y);
  expect(await noSideScroll(page)).toBe(375);
  await banner.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath("mail.png"), animations: "disabled" });
});
