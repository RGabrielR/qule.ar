import { expect, test, type Request } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 } });

const hide = () => {
  Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
};

test("mide abrir y cambiar de pantalla, y lo manda sin la sesión al pasar a segundo plano", async ({ page, baseURL }) => {
  await page.addInitScript(() => { Math.random = () => 0; }); // que esta apertura se mida
  await signIn(page, await createAccount(baseURL!, "Ana Reloj"));
  const sent: Request[] = [];
  page.on("request", (r) => { if (r.url().endsWith("/api/timings")) sent.push(r); });
  await page.goto("/cerca");
  for (const name of ["Grupos", "Mensajes", "Yo", "Gente"]) {
    await page.getByRole("link", { name, exact: true }).click();
    await page.waitForTimeout(150);
  }
  await expect(page.getByRole("button", { name: /^Filtros/ })).toBeVisible();
  await page.waitForTimeout(150);
  const answered = page.waitForResponse((r) => r.url().endsWith("/api/timings"));
  await page.evaluate(hide);
  expect((await answered).status()).toBe(200);
  expect(sent).toHaveLength(1);
  const { timings } = sent[0].postDataJSON() as { timings: { screen: string; ms: number }[] };
  expect(timings.map((t) => t.screen)).toEqual(["abrir-web", "grupos", "mensajes", "yo", "gente"]);
  for (const t of timings) {
    expect(Object.keys(t).sort()).toEqual(["ms", "screen"]);
    expect(t.ms).toBeGreaterThan(0);
    expect(t.ms).toBeLessThan(10_000);
  }
  expect((await sent[0].allHeaders()).cookie).toBeUndefined();
});

test("la mayoría de las veces no mide nada", async ({ page, baseURL }) => {
  await page.addInitScript(() => { Math.random = () => 0.9; });
  await signIn(page, await createAccount(baseURL!, "Ana Sin Reloj"));
  let sent = 0;
  page.on("request", (r) => { if (r.url().endsWith("/api/timings")) sent++; });
  await page.getByRole("link", { name: "Yo", exact: true }).click();
  await page.waitForTimeout(200);
  await page.evaluate(hide);
  await page.waitForTimeout(300);
  expect(sent).toBe(0);
});
