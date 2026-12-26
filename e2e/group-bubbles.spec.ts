import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

for (const theme of ["oscuro", "penumbra"]) {
  test(`en los grupos, cada mensaje va en su burbuja y lo propio se distingue (${theme}, 375 px)`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    await signIn(page, await createAccount(baseURL!, "Nico Burbujas"));
    const { user } = await (await page.request.get("/api/me")).json();
    const me = { id: user.id, name: "Nico Burbujas" };
    const ana = { id: "ana", name: "Ana" };
    const start = Date.now() - 10 * 60_000;
    const list = [
      { author: ana, body: "¿Quién va hoy?" },
      { author: ana, body: "Yo llego a las nueve, después de cenar con mi familia, así que guárdenme un lugar en la mesa." },
      { author: me, body: "Yo voy" },
      { author: me, body: "Dale, @Ana, te guardo uno", mentions: [{ start: 6, end: 10 }], replyTo: { id: "1", authorName: "Ana", body: "Yo llego a las nueve, después de cenar con mi familia" } },
      { author: { id: "beto", name: "Beto" }, body: "a".repeat(120), replyTo: { id: "2", authorName: "Nico", body: "Yo voy" } },
    ].map((m, i) => ({ id: String(i), status: "published", scheduledAt: new Date(start + i * 20_000).toISOString(), ...m }));
    await page.route("**/api/groups/general/messages*", (route) => route.fulfill({ json: { messages: list, queued: [], hasMore: false } }));
    await page.goto("/grupos/general");
    const row = (i: number) => page.locator(`#gm-${i}`);
    const bubble = (i: number) => row(i).locator(".gmsg__bubble");
    await expect(bubble(4)).toBeVisible();

    const color = (i: number) => bubble(i).evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(await color(0)).toBe(await color(4));
    expect(await color(2)).not.toBe(await color(0));
    // Lo de los demás, a la izquierda; lo propio, a la derecha y con tu foto
    expect((await bubble(0).boundingBox())!.x).toBeLessThan(80);
    const [mine, avatar] = [(await bubble(2).boundingBox())!, (await row(2).getByRole("link", { name: "Ver perfil de Nico Burbujas" }).boundingBox())!];
    expect(avatar.x).toBeGreaterThanOrEqual(mine.x + mine.width);
    expect(avatar.x + avatar.width).toBeLessThanOrEqual(375);
    // El segundo mensaje seguido de la misma persona no repite foto ni nombre
    await expect(row(0).getByRole("link", { name: "Ver perfil de Ana" })).toBeVisible();
    await expect(row(1).getByRole("link", { name: "Ver perfil de Ana" })).toHaveCount(0);
    // La cita va adentro de la burbuja
    await expect(bubble(3).getByRole("button", { name: /Ana Yo llego/ })).toBeVisible();
    expect(await page.locator(".chat__list").evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    await page.screenshot({ path: test.info().outputPath(`burbujas-${theme}.png`) });
  });
}
