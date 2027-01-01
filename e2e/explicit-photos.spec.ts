import { expect, request, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { createAccount, signIn } from "./fixtures";

// El servidor de las pruebas corre la cola con un detector de mentira (EXPLICIT_CHECK=test, ver e2e/server.mjs):
// marca como explícitas las fotos rojas. El modelo de verdad (NudeNet) no se usa en las pruebas.
test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });

type Account = Awaited<ReturnType<typeof createAccount>>;

async function addPhotos(baseURL: string, account: Account, colors: string[], ai?: "generated") {
  const api = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL } });
  try {
    await expect(await api.post("/api/auth/sign-in/email", { data: { email: account.email, password: account.password } })).toBeOK();
    for (const background of colors) {
      const buffer = await sharp({ create: { width: 600, height: 750, channels: 3, background } }).png().toBuffer();
      await expect(await api.post("/api/me/photos", { multipart: { file: { name: "foto.png", mimeType: "image/png", buffer }, ...(ai && { ai }) } })).toBeOK();
    }
    // Espera a que la cola revise las fotos (la de prueba mira cada segundo)
    await expect.poll(async () => {
      const me = await (await api.get("/api/me")).json();
      return (me.photos as { explicit: boolean }[]).map((p) => p.explicit);
    }, { timeout: 15_000 }).toEqual(colors.map((c) => c === "red"));
  } finally {
    await api.dispose();
  }
}

const tile = (page: Page, account: Account) => page.getByRole("link", { name: new RegExp(`^${account.name}(?:,|$)`) });
/**
 * El cartel de avisos queda fijo abajo y, con mucha gente en la grilla, puede tapar la foto que se quiere tocar.
 * Aparece un momento después de cargar, así que mirar si está y cerrarlo fallaba si llegaba justo después: se entra
 * como quien ya eligió «Ahora no». Va antes de signIn.
 */
async function hideNotifyBanner(page: Page) {
  await page.addInitScript(() => localStorage.setItem("mortero:avisos-oculto", String(Date.now())));
}

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

for (const theme of ["oscuro", "penumbra"]) {
  test(`las fotos explícitas se ven borrosas para quien eligió taparlas (${theme}, 375 px)`, async ({ page, browser, baseURL }) => {
    // Son varias pantallas y dos cuentas: con toda la suite en paralelo, 30 s quedan justos
    test.setTimeout(60_000);
    const author = await createAccount(baseURL!, "Autor Fotos");
    const viewer = await createAccount(baseURL!, "Mira Tapado");
    await addPhotos(baseURL!, author, ["red", "orange"]);
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);

    await hideNotifyBanner(page);

    // Cuenta nueva: la opción viene prendida. En la grilla, la foto del autor se ve borrosa.
    await signIn(page, viewer);
    const cell = tile(page, author);
    await expect(cell).toHaveAccessibleName(/foto tapada/);
    await expect(cell).toHaveClass(/tile--blur/);
    expect(await cell.locator("img").evaluate((img) => getComputedStyle(img).filter)).toContain("blur");
    await expect(page.getByRole("region", { name: "Tapar fotos explícitas" })).toHaveCount(0);
    expect(await noSideScroll(page)).toBe(375);

    // En el perfil sigue tapada, con "Ver foto". La segunda (naranja) no está tapada.
    await cell.click();
    await expect(page.getByRole("heading", { name: author.name, exact: true })).toBeVisible();
    const cover = page.locator(".profile__photo");
    await expect(cover.locator(".profile__cover-media--blur")).toHaveCount(1);
    const reveal = cover.getByRole("button", { name: "Ver foto" });
    await expect(reveal).toBeVisible();
    expect(await noSideScroll(page)).toBe(375);
    await page.screenshot({ path: test.info().outputPath(`perfil-tapado-${theme}.png`) });
    await reveal.click();
    await expect(cover.locator(".profile__cover-media--blur")).toHaveCount(0);
    await expect(reveal).toHaveCount(0);
    await cover.getByRole("button", { name: "Foto siguiente" }).click();
    await expect(cover.locator(".profile__cover-media--blur")).toHaveCount(0);

    // Apagándola en Configuración, la grilla se ve normal (y la misma gente)
    await page.goto("/yo/configuracion");
    const option = page.getByRole("checkbox", { name: /^Tapar fotos explícitas\./ });
    await expect(option).toBeChecked();
    const saved = page.waitForResponse((r) => r.url().endsWith("/api/me/privacy") && r.request().method() === "PUT");
    await option.click();
    expect((await saved).ok()).toBe(true);
    await expect(option).not.toBeChecked();
    await page.getByRole("link", { name: "Gente", exact: true }).click();
    await expect(tile(page, author)).not.toHaveClass(/tile--blur/);

    // Quien la subió la ve normal, sabe que está tapada y puede pedir que la revisen
    const ownContext = await browser.newContext({ baseURL, viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
    try {
      const own = await ownContext.newPage();
      await own.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
      await signIn(own, author);
      await own.goto("/yo/editar");
      await expect(own.getByText("Tapada", { exact: false }).first()).toBeVisible();
      await expect(own.locator(".photos__item img").first()).toBeVisible();
      expect(await own.locator(".photos__item img").first().evaluate((img) => getComputedStyle(img).filter)).toBe("none");
      await own.getByRole("button", { name: "Pedir revisión" }).click();
      await expect(own.getByText("Revisión pedida")).toBeVisible();
      expect(await noSideScroll(own)).toBe(375);
      await own.screenshot({ path: test.info().outputPath(`mis-fotos-${theme}.png`) });
    } finally {
      await ownContext.close();
    }
  });
}

test("a las cuentas que ya existían se les avisa que la opción existe (375 px)", async ({ page, baseURL }) => {
  const author = await createAccount(baseURL!, "Autor Aviso");
  const old = await createAccount(baseURL!, "Cuenta Vieja");
  await addPhotos(baseURL!, author, ["red"]);
  await signIn(page, old);
  // Como quedan las cuentas de antes de la migración: con la opción apagada
  await expect(await page.request.put("/api/me/privacy", { headers: { Origin: baseURL! }, data: { hideExplicit: false } })).toBeOK();
  await page.reload();
  await expect(tile(page, author)).not.toHaveClass(/tile--blur/);
  const notice = page.getByRole("region", { name: "Tapar fotos explícitas" });
  await expect(notice).toBeVisible();
  expect(await noSideScroll(page)).toBe(375);
  await page.screenshot({ path: test.info().outputPath("aviso-cuenta-vieja.png") });
  await notice.getByRole("button", { name: "Taparlas" }).click();
  await expect(notice).toHaveCount(0);
  await expect(tile(page, author)).toHaveClass(/tile--blur/);
});

test("quien tapa las fotos explícitas puede avisar de una que se escapó (375 px)", async ({ page, baseURL }) => {
  const author = await createAccount(baseURL!, "Autor Escapada");
  const viewer = await createAccount(baseURL!, "Mira Avisa");
  await addPhotos(baseURL!, author, ["orange"]);
  await hideNotifyBanner(page);
  await signIn(page, viewer);
  await tile(page, author).click();
  await expect(page.getByRole("heading", { name: author.name, exact: true })).toBeVisible();
  const cover = page.locator(".profile__photo");
  await expect(cover.locator(".profile__cover-media--blur")).toHaveCount(0);

  await page.screenshot({ path: test.info().outputPath("antes-del-aviso.png") });
  // Tocar el botón no manda nada: primero pregunta, y se puede cancelar
  let posts = 0;
  page.on("request", (r) => { if (r.url().includes("/explicit-flag")) posts++; });
  const options = cover.getByRole("button", { name: "Opciones de la foto" });
  const flag = cover.getByRole("button", { name: "Avisar que es explícita" });
  // A la vista queda solo el botón de opciones
  await expect(flag).toBeHidden();
  const dialog = page.getByRole("dialog", { name: "¿Esta foto es explícita?" });
  await options.click();
  await page.screenshot({ path: test.info().outputPath("opciones-de-la-foto.png"), animations: "disabled" });
  await flag.click();
  await expect(dialog).toBeVisible();
  expect(await noSideScroll(page)).toBe(375);
  await page.screenshot({ path: test.info().outputPath("confirmar-aviso.png"), animations: "disabled" });
  await dialog.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(cover.locator(".profile__cover-media--blur")).toHaveCount(0);
  await expect(options).toBeFocused();
  await expect(flag).toBeHidden();

  // Si falla, lo dice en la misma hoja y la foto sigue como estaba
  await page.route("**/explicit-flag", (r) => r.fulfill({ status: 500, json: { error: "Falló" } }), { times: 1 });
  await options.click();
  await flag.click();
  await dialog.getByRole("button", { name: "Sí, es explícita" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(cover.locator(".profile__cover-media--blur")).toHaveCount(0);
  expect(posts).toBe(1);

  const sent = page.waitForResponse((r) => r.url().includes("/explicit-flag") && r.request().method() === "POST");
  await dialog.getByRole("button", { name: "Sí, es explícita" }).click();
  expect((await sent).ok()).toBe(true);
  // Se le tapa en el momento y el botón ya no está
  await expect(cover.locator(".profile__cover-media--blur")).toHaveCount(1);
  await expect(cover.getByRole("button", { name: "Ver foto" })).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(options).toHaveCount(0);
  const notice = page.getByRole("status").filter({ hasText: "Gracias por avisar" });
  await expect(notice).toBeVisible();
  await expect.poll(() => notice.evaluate((n) => getComputedStyle(n).opacity)).toBe("1");
  expect(await noSideScroll(page)).toBe(375);
  await page.screenshot({ path: test.info().outputPath("aviso-foto-escapada.png") });
});

test('al bajar en Gente, el aviso "Hecha con IA" pasa por debajo del título', async ({ page, baseURL }) => {
  const author = await createAccount(baseURL!, "Autor Grilla IA");
  await addPhotos(baseURL!, author, ["orange"], "generated");
  await hideNotifyBanner(page);
  await signIn(page, await createAccount(baseURL!, "Mira Grilla IA"));
  const chip = tile(page, author).locator(".ai-chip");
  await expect(chip).toBeVisible();
  // Con poca gente la grilla no llega a correrse hasta el título. Mientras dura la animación de entrada, las capas son otras
  await page.addStyleTag({ content: ".grid { padding-bottom: 200vh; } .grid > .arrive { animation: none; } .ai-chip { pointer-events: auto !important; }" });
  const onTop = await chip.evaluate((el) => {
    const bar = document.querySelector(".topbar")!.getBoundingClientRect();
    let scroller: Element | null = el.parentElement;
    while (scroller && !(scroller.scrollHeight > scroller.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement;
    scroller ??= document.scrollingElement!;
    scroller.scrollTop += el.getBoundingClientRect().top - bar.top - bar.height / 2;
    const at = el.getBoundingClientRect();
    const hit = document.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2);
    return { underBar: at.top >= bar.top && at.bottom <= bar.bottom, bar: !!hit?.closest(".topbar") };
  });
  expect(onTop).toEqual({ underBar: true, bar: true });
});

for (const theme of ["oscuro", "penumbra"]) {
  test(`el aviso "Hecha con IA" no tapa las opciones de la foto (${theme}, 375 px)`, async ({ page, baseURL }) => {
    const author = await createAccount(baseURL!, "Autor Con IA");
    const viewer = await createAccount(baseURL!, "Mira Con IA");
    await addPhotos(baseURL!, author, ["orange", "orange"], "generated");
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    await hideNotifyBanner(page);
    await signIn(page, viewer);
    await tile(page, author).click();
    await expect(page.getByRole("heading", { name: author.name, exact: true })).toBeVisible();
    const cover = page.locator(".profile__photo");
    const chip = cover.locator(".ai-chip--cover");
    const flag = cover.getByRole("button", { name: "Opciones de la foto" });
    const back = cover.getByRole("button", { name: "Volver" });
    await expect(chip).toBeVisible();
    await expect(flag).toBeVisible();
    const [chipBox, flagBox, backBox] = [await chip.boundingBox(), await flag.boundingBox(), await back.boundingBox()];
    // El botón a la derecha de la flecha y el aviso debajo del botón, sin encimarse
    expect(flagBox!.y + flagBox!.height).toBeLessThanOrEqual(chipBox!.y);
    expect(backBox!.x + backBox!.width).toBeLessThanOrEqual(flagBox!.x);
    expect(await noSideScroll(page)).toBe(375);
    await page.screenshot({ path: test.info().outputPath(`con-ia-${theme}.png`), animations: "disabled" });

    // Al tapar la foto se va el botón y el aviso vuelve al borde
    await flag.click();
    await cover.getByRole("button", { name: "Avisar que es explícita" }).click();
    await page.screenshot({ path: test.info().outputPath(`confirmar-${theme}.png`), animations: "disabled" });
    await page.getByRole("dialog").getByRole("button", { name: "Sí, es explícita" }).click();
    await expect(cover.getByRole("button", { name: "Ver foto" })).toBeVisible();
    await expect(flag).toHaveCount(0);
    const [alone, photo] = [await chip.boundingBox(), await cover.boundingBox()];
    expect(photo!.x + photo!.width - (alone!.x + alone!.width)).toBeCloseTo(16, 0);
  });
}

test("las fotitos del chat general y de Toques también se tapan (375 px)", async ({ page, baseURL }) => {
  test.setTimeout(60_000);
  const author = await createAccount(baseURL!, "Autor Fotito");
  const viewer = await createAccount(baseURL!, "Mira Fotito");
  await addPhotos(baseURL!, author, ["red"]);

  // El autor le manda un toque y escribe en el chat general
  const api = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  try {
    await expect(await api.post("/api/auth/sign-in/email", { data: { email: author.email, password: author.password } })).toBeOK();
    await signIn(page, viewer);
    const me = await (await page.request.get("/api/me")).json();
    await expect(await api.post(`/api/users/${me.user.id}/toques`, { data: { kind: "hola" } })).toBeOK();
    await expect(await api.post("/api/groups/general/messages", { data: { body: "Hola desde la foto tapada" } })).toBeOK();
  } finally {
    await api.dispose();
  }

  // Toques, en Mensajes (la dirección vieja sigue llevando ahí): la foto del autor, borrosa como en la grilla
  await page.goto("/cerca/toques");
  await expect(page).toHaveURL(/\/toques$/);
  const row = page.getByRole("link", { name: new RegExp(`^${author.name}: te mandó un toque`) });
  await expect(row.locator(".avatar--blur")).toHaveCount(1);

  // Chat general: la fotito redonda del autor, borrosa
  await page.goto("/grupos/general");
  const message = page.locator(".gmsg").filter({ hasText: "Hola desde la foto tapada" });
  const avatar = message.locator(".avatar--blur");
  await expect(avatar).toHaveCount(1);
  expect(await avatar.locator("img").evaluate((img) => getComputedStyle(img).filter)).toContain("blur");
  expect(await noSideScroll(page)).toBe(375);
  await page.screenshot({ path: test.info().outputPath("chat-general-tapado.png") });
});
