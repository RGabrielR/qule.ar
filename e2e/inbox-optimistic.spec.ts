import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 640 } });

test("bloquear o vaciar un chat lo saca de la bandeja en el acto, sin recargarla ni volver arriba; si falla, vuelve", async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const me = await createAccount(baseURL!, "Bandeja");
  await signIn(page, me);
  const myId = (await (await page.request.get("/api/me")).json()).user.id as string;
  // Varios chats, así la bandeja tiene para desplazarse
  const names: string[] = [];
  for (let i = 0; i < 10; i++) {
    const other = await createAccount(baseURL!, `Persona ${i}`);
    names.push(other.name);
    const p = await browser.newPage({ baseURL });
    await signIn(p, other);
    const headers = { Origin: baseURL! };
    const { id } = await (await p.request.post("/api/conversations", { headers, data: { userId: myId } })).json();
    await expect(await p.request.post(`/api/conversations/${id}/messages`, { headers, data: { body: `Hola ${i}` } })).toBeOK();
    await p.close();
  }

  await page.goto("/mensajes");
  const rows = page.locator(".inbox__row");
  await expect(rows).toHaveCount(10);
  const scroller = page.locator(".page").first();
  await scroller.evaluate((el) => el.scrollTo(0, 160));
  const before = await scroller.evaluate((el) => el.scrollTop);
  expect(before).toBeGreaterThan(100);

  const act = async (name: string, action: "Bloquear" | "Vaciar chat") => {
    await page.locator(".inbox__row", { hasText: name }).locator(".inbox__item").press("Shift+F10");
    await page.getByRole("menuitem", { name: action }).click();
    await page.getByRole("dialog").getByRole("button", { name: action }).click();
  };

  // Bloquear: la fila se va enseguida, la lista no se vacía (sin esqueleto) y el lugar se mantiene
  await act(names[3], "Bloquear");
  await expect(page.locator(".inbox__row", { hasText: names[3] })).toHaveCount(0);
  await expect(rows).toHaveCount(9);
  await expect(page.locator(".skeleton, [class*=skeleton]")).toHaveCount(0);
  expect(Math.abs((await scroller.evaluate((el) => el.scrollTop)) - before)).toBeLessThan(80);

  // Vaciar con el servidor caído: vuelve a su lugar y se avisa
  await page.route("**/api/conversations/*", (route) =>
    route.request().method() === "DELETE" ? route.fulfill({ status: 500, json: { error: "caído" } }) : route.continue());
  await act(names[5], "Vaciar chat");
  await expect(page.getByRole("alert")).toContainText("No se pudo vaciar el chat");
  await expect(page.locator(".inbox__row", { hasText: names[5] })).toHaveCount(1);
  await expect(rows).toHaveCount(9);
});
