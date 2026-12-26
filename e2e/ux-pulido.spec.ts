import { expect, request, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

type Account = Awaited<ReturnType<typeof createAccount>>;

async function login(baseURL: string, account: Account) {
  const api = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL } });
  await expect(await api.post("/api/auth/sign-in/email", { data: { email: account.email, password: account.password } })).toBeOK();
  const me = await (await api.get("/api/me")).json();
  return { api, id: me.user.id as string };
}

test.describe("en el celular (375 px)", () => {
  test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });

  test("el modo lento se lee entero, sin palabras sueltas en otro renglón", async ({ page, baseURL }) => {
    const viewer = await createAccount(baseURL!, "Mira Lento");
    const owner = await createAccount(baseURL!, "Dueña Lento");
    const d = await login(baseURL!, owner);
    const group = await (await d.api.post("/api/groups", { data: { name: `Mates ${Date.now()}` } })).json();
    await d.api.dispose();
    await page.addInitScript(() => localStorage.setItem("mortero:avisos-oculto", String(Date.now())));
    await signIn(page, viewer);

    // Vista de un grupo ajeno: cada dato en un solo renglón
    await page.goto(`/grupos/${group.id}`);
    const meta = page.locator(".preview__meta > span");
    await expect(meta).toHaveText(["1 miembro", /^Modo lento · \d+ mensajes? cada /]);
    for (const span of await meta.all()) expect(await span.evaluate((el) => el.getClientRects().length)).toBe(1);
    await page.screenshot({ path: test.info().outputPath("grupo.png"), animations: "disabled" });

    // Chat general: debajo del nombre, el ritmo entra sin cortarse; el lector de pantalla oye "Modo lento"
    await page.goto("/grupos/general");
    const sub = page.locator(".topbar__sub");
    await expect(sub).toHaveText(/^Modo lento: \d+ mensajes? cada /);
    expect(await sub.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath("general.png"), animations: "disabled" });
  });

  test("un botón principal deshabilitado se ve gris", async ({ page, baseURL }) => {
    await page.addInitScript(() => localStorage.setItem("mortero:avisos-oculto", String(Date.now())));
    await signIn(page, await createAccount(baseURL!, "Mira Gris"));
    await page.goto("/yo/sugerencias");
    const send = page.getByRole("button", { name: "Mandar" });
    await expect(send).toBeDisabled();
    const [bg, surface] = await send.evaluate((el) => [
      getComputedStyle(el).backgroundColor,
      (() => { const probe = document.createElement("div"); probe.style.background = "var(--surface-2)"; document.body.append(probe); const c = getComputedStyle(probe).backgroundColor; probe.remove(); return c; })(),
    ]);
    expect(bg).toBe(surface);
    await page.getByRole("textbox").fill("La grilla tarda en cargar");
    await expect(send).toBeEnabled();
    // El color pasa con una transición corta
    await expect.poll(() => send.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(surface);
    await page.screenshot({ path: test.info().outputPath("sugerencias.png"), animations: "disabled" });
  });
});

test("en compu, con la lista a la vista, la charla no muestra la flecha para volver", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const me = await createAccount(baseURL!, "Mira Compu");
  const other = await createAccount(baseURL!, "Otro Compu");
  const o = await login(baseURL!, other);
  const m = await login(baseURL!, me);
  const conv = await (await o.api.post("/api/conversations", { data: { userId: m.id } })).json();
  await o.api.post(`/api/conversations/${conv.id}/messages`, { data: { body: "¡Hola!" } });
  await Promise.all([o.api.dispose(), m.api.dispose()]);
  await page.addInitScript(() => localStorage.setItem("mortero:avisos-oculto", String(Date.now())));
  await signIn(page, me);
  await page.goto(`/mensajes/${conv.id}`);
  await expect(page.locator(".split__list")).toBeVisible();
  // "¡Hola!" está también en la lista, como vista previa: se busca en la charla
  await expect(page.getByRole("log", { name: "Mensajes" }).getByText("¡Hola!")).toBeVisible();
  await expect(page.locator(".split__detail").getByRole("button", { name: "Volver" })).toBeHidden();
  await page.goto("/grupos/general");
  await expect(page.locator(".split__detail").getByRole("button", { name: "Volver a Grupos" })).toBeHidden();
  await page.screenshot({ path: test.info().outputPath("compu.png"), animations: "disabled" });
});
