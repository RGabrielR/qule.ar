import { expect, request, test } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

test("se puede reaccionar con risa a un mensaje, pero no mandarla como toque", async ({ baseURL }) => {
  const ana = await createAccount(baseURL!, "Ana Risa");
  const beto = await createAccount(baseURL!, "Beto Risa");
  const login = async (account: typeof ana) => {
    const api = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
    await expect(await api.post("/api/auth/sign-in/email", { data: { email: account.email, password: account.password } })).toBeOK();
    const me = await (await api.get("/api/me")).json();
    return { api, id: me.user.id as string };
  };
  const a = await login(ana);
  const b = await login(beto);
  try {
    const conv = await (await a.api.post("/api/conversations", { data: { userId: b.id } })).json();
    const sent = await a.api.post(`/api/conversations/${conv.id}/messages`, { data: { body: "¿Sabés cuál es el colmo de un mate? Que lo ceben." } });
    await expect(sent).toBeOK();
    const message = await sent.json();

    await expect(await b.api.put(`/api/reactions/dm/${message.id}`, { data: { kind: "risa" } })).toBeOK();
    const { messages } = await (await a.api.get(`/api/conversations/${conv.id}/messages`)).json();
    expect(messages.find((m: { id: string }) => m.id === message.id).reactions).toEqual([{ kind: "risa", by: [b.id] }]);

    expect((await b.api.post(`/api/users/${a.id}/toques`, { data: { kind: "risa" } })).status()).toBe(400);
  } finally {
    await a.api.dispose();
    await b.api.dispose();
  }
});

test("las reacciones se bajan al abrir la app: el selector las muestra aunque se corte la señal", async ({ page, context, baseURL }) => {
  const me = await createAccount(baseURL!, "Rita Recibe");
  const responses = new Map<string, string>();
  page.on("response", (r) => {
    const url = new URL(r.url());
    if (url.pathname.startsWith("/reacciones/")) responses.set(url.pathname, r.headers()["cache-control"]);
  });
  await signIn(page, me);
  const sent = await page.request.post("/api/groups", { data: { name: uniqueName("Reacciones") }, headers: { Origin: baseURL! } });
  const { id } = await sent.json();
  await expect(await page.request.post(`/api/groups/${id}/messages`, {
    data: { body: "¿Unos mates?" }, headers: { Origin: baseURL!, "Idempotency-Key": crypto.randomUUID() },
  })).toBeOK();
  await page.goto(`/grupos/${id}`);
  const message = page.locator(".gmsg", { hasText: "¿Unos mates?" });
  await expect(message).toBeVisible();
  await page.waitForLoadState("load");
  await expect.poll(() => responses.size).toBe(17);
  for (const cache of responses.values()) expect(cache).toContain("immutable");
  // Sin versión en la dirección no se guarda: el dibujo podría cambiar
  expect((await page.request.get("/reacciones/fuego.svg")).headers()["cache-control"]).toBe("no-cache");

  await context.setOffline(true);
  await message.press("Enter");
  const icons = page.getByRole("group", { name: "Reaccionar" }).locator("img");
  await expect(icons.first()).toBeVisible();
  await expect.poll(() => icons.evaluateAll((imgs) => imgs.every((img) => (img as HTMLImageElement).naturalWidth > 0))).toBe(true);
});

for (const theme of ["oscuro", "penumbra"]) {
  test(`las reacciones se mueven en el selector, en el mensaje y en Toques (${theme}, 375 px)`, async ({ page, browser, baseURL }) => {
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const me = await createAccount(baseURL!, "Rita Recibe");
    const other = await createAccount(baseURL!, "Tomi Toca");
    await signIn(page, me);
    const myId = (await (await page.request.get("/api/me")).json()).user.id as string;
    const otherPage = await browser.newPage({ baseURL });
    try {
      await signIn(otherPage, other);
      const headers = { Origin: baseURL! };
      await expect(await otherPage.request.post(`/api/users/${myId}/toques`, { data: { kind: "durazno" }, headers })).toBeOK();
      const conv = await (await otherPage.request.post("/api/conversations", { data: { userId: myId }, headers })).json();
      await expect(await otherPage.request.post(`/api/conversations/${conv.id}/messages`, { data: { body: "¿Unos mates?" }, headers })).toBeOK();
      await page.goto(`/mensajes/${conv.id}`);
    } finally {
      await otherPage.close();
    }

    const message = page.locator(".message-gesture", { hasText: "¿Unos mates?" });
    await message.press("Enter");
    const picker = page.getByRole("group", { name: "Reaccionar" });
    const option = (name: string) => picker.getByRole("button", { name, exact: true });
    for (const name of ["Hola", "Fuego", "Rayo", "Lengua", "Te miro", "Con ganas", "Durazno", "Corazón", "Enamorado", "Jaja"]) {
      for (const part of await option(name).locator("img").all()) {
        await expect(part).not.toHaveCSS("animation-name", "none");
        await expect(part).toHaveCSS("animation-iteration-count", "infinite");
      }
      // Las piezas son las del archivo y en el mismo orden: si falta una no se dibuja, y con un id mal escrito sale el dibujo entero
      const parts = await option(name).locator("img").evaluateAll((imgs) => imgs.map((img) => img.getAttribute("src")!.split("#")));
      const svg = await (await page.request.get(parts[0][0])).text();
      expect(parts.map(([, id]) => id)).toEqual([...svg.matchAll(/^ {2}<g id="(\w+)"/gm)].map((m) => m[1]));
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    await page.screenshot({ path: test.info().outputPath(`selector-${theme}.png`) });

    // Con movimiento reducido, quietas
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(option("Fuego").locator("img").first()).toHaveCSS("animation-name", "none");
    await page.emulateMedia({ reducedMotion: "no-preference" });

    await option("Fuego").click();
    const chip = message.getByRole("button", { name: "Fuego: 1, la tuya" });
    await expect(chip.locator("img").first()).toHaveCSS("animation-iteration-count", "2");
    await page.screenshot({ path: test.info().outputPath(`mensaje-${theme}.png`) });

    // En Toques el ícono llena el círculo, como cuando era un solo dibujo
    await page.goto("/cerca/toques");
    const badge = page.locator(".tile__reaction");
    await expect(badge.locator("img")).toHaveCount(2);
    for (const part of await badge.locator("img").all()) await expect(part).toHaveCSS("width", "38px");
    await page.screenshot({ path: test.info().outputPath(`toques-${theme}.png`) });
  });
}
