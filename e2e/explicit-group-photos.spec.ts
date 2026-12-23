import { expect, request, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { createAccount, signIn, uniqueName } from "./fixtures";

// El detector de mentira de las pruebas marca como explícitas las fotos rojas (ver e2e/explicit-photos.spec.ts)
test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, reducedMotion: "reduce", serviceWorkers: "block" });

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

for (const theme of ["oscuro", "penumbra"]) {
  test(`las fotos explícitas de los grupos se tapan para quien lo eligió (${theme}, 375 px)`, async ({ page, baseURL }) => {
    test.setTimeout(60_000);
    const owner = await createAccount(baseURL!, "Ana Grupo");
    const viewer = await createAccount(baseURL!, "Mira Grupo");
    const name = uniqueName("Foto tapada");
    const api = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
    let id = "";
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    await signIn(page, viewer);
    const me = await (await page.request.get("/api/me")).json();
    try {
      await expect(await api.post("/api/auth/sign-in/email", { data: { email: owner.email, password: owner.password } })).toBeOK();
      const created = await api.post("/api/groups", { data: { name } });
      await expect(created).toBeOK();
      ({ id } = await created.json());
      const buffer = await sharp({ create: { width: 600, height: 600, channels: 3, background: "red" } }).png().toBuffer();
      await expect(await api.post(`/api/groups/${id}/photo`, { multipart: { file: { name: "foto.png", mimeType: "image/png", buffer } } })).toBeOK();
      await expect.poll(async () => (await (await api.get(`/api/groups/${id}`)).json()).photoExplicit, { timeout: 20_000 }).toBe(true);
      await expect(await api.post(`/api/groups/${id}/invites`, { data: { userId: me.user.id } })).toBeOK();
    } finally {
      await api.dispose();
    }

    // Antes de entrar al grupo, su foto ya va borrosa; tocarla la muestra
    const reveal = page.getByRole("button", { name: "Foto del grupo tapada. Ver foto" });
    await page.goto(`/grupos/${id}`);
    await reveal.click();
    await expect(page.locator(".gcard__icon--big.gcard__icon--photo")).toBeVisible();
    const [invite] = await (await page.request.get("/api/invites")).json();
    expect(invite.group.photoExplicit).toBe(true);
    await expect(await page.request.post(`/api/invites/${invite.id}/accept`, { headers: { Origin: baseURL! } })).toBeOK();

    // En Mis grupos
    await page.goto("/grupos");
    await expect(page.locator("a.gcard").filter({ hasText: name }).locator(".gcard__icon--blur")).toBeVisible();
    await page.screenshot({ path: test.info().outputPath(`lista-tapada-${theme}.png`) });

    // Las fotos que se mandan dependen de una lista de grupos del servidor: acá se arman con respuestas de mentira
    const photo = (key: string, photoExplicit?: true | "pending", author = "beto") => ({
      id: `foto-${key}`, groupId: id, body: "", status: "published", scheduledAt: new Date().toISOString(), photo: "available", photoExplicit,
      author: { id: author, name: author === "beto" ? "Beto" : viewer.name, photo: null }, replyTo: null, reactions: [],
    });
    const photos = [photo("roja", true), photo("nueva", "pending"), photo("comun"), photo("mia", true, me.user.id)];
    const image = await sharp({ create: { width: 90, height: 120, channels: 3, background: "#c0392b" } }).webp().toBuffer();
    await page.route((url) => url.pathname === `/api/groups/${id}`, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...await response.json(), photoPilot: true } });
    });
    await page.route((url) => url.pathname === `/api/groups/${id}/messages`, (route) => route.fulfill({ json: { messages: [], queued: [], hasMore: false } }));
    await page.route((url) => url.pathname === `/api/groups/${id}/photos`, (route) => route.fulfill({ json: { photos, hasOlder: false, hasNewer: false } }));
    await page.route((url) => url.pathname.startsWith(`/api/groups/${id}/messages/foto-`), (route) => route.fulfill({ body: image, contentType: "image/webp" }));

    // En el encabezado del chat, la foto del grupo va borrosa
    await page.goto(`/grupos/${id}`);
    const icon = page.locator(".topbar .gcard__icon--blur");
    await expect(icon).toBeVisible();
    expect(await icon.locator("img").evaluate((img) => getComputedStyle(img).filter)).toContain("blur");

    // En el visor: tapadas la explícita y la que falta revisar, no la común ni la propia
    await page.getByRole("button", { name: "Opciones del grupo" }).click();
    await page.getByText("Ver fotos del grupo").click();
    const items = page.locator(".photo-feed[open] .photo-feed__item");
    await expect(items).toHaveCount(4);
    const covered = (i: number) => items.nth(i).locator(".photo-feed__photo--blur");
    await expect(covered(0)).toHaveCount(1);
    await expect(items.nth(0).getByText("Foto explícita")).toBeVisible();
    await expect(covered(1)).toHaveCount(1);
    await expect(items.nth(1).getByText("Foto sin revisar todavía")).toHaveCount(1);
    await expect(covered(2)).toHaveCount(0);
    await expect(covered(3)).toHaveCount(0);
    await expect(items.nth(0).locator("img[src*='/photo']")).toBeVisible();
    expect(await items.nth(0).locator("img[src*='/photo']").evaluate((img) => getComputedStyle(img).filter)).toContain("blur");
    expect(await noSideScroll(page)).toBe(375);
    await page.screenshot({ path: test.info().outputPath(`visor-tapado-${theme}.png`) });
    // Destapar una no destapa las demás
    await items.nth(0).getByRole("button", { name: "Ver foto" }).click();
    await expect(covered(0)).toHaveCount(0);
    await expect(covered(1)).toHaveCount(1);
    await page.getByRole("button", { name: "Cerrar fotos" }).click();
    // Cerrarlas vuelve un paso en el historial: hasta que termina, cortaría el page.goto que sigue
    await expect(page.locator(".photo-feed[open]")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => Boolean(window.history.state?.usr?.chatPhoto))).toBe(false);

    // En la información del grupo, también
    await page.goto(`/grupos/${id}/info`);
    await expect(reveal).toBeVisible();
    expect(await noSideScroll(page)).toBe(375);
    await page.screenshot({ path: test.info().outputPath(`info-tapada-${theme}.png`) });
    await reveal.click();
    await expect(reveal).toHaveCount(0);
    await expect(page.locator(".gcard__icon--big.gcard__icon--photo")).toBeVisible();

    // Con la opción apagada, no se tapa nada
    await expect(await page.request.put("/api/me/privacy", { headers: { Origin: baseURL! }, data: { hideExplicit: false } })).toBeOK();
    await page.reload();
    await expect(page.locator(".gcard__icon--big.gcard__icon--photo")).toBeVisible();
    await expect(page.locator(".gcard__icon--blur")).toHaveCount(0);
  });
}
