import { expect, test, type Page } from "@playwright/test";
import { createAccount, logIn, uniqueName } from "./fixtures";

// La línea de ayuda de "Nadie brinda solo" (features/awareness/HelpLine.tsx).
// El servidor de pruebas no tiene NOCHEBUENA_GROUP_ID: /api/config se completa en el navegador.
const summary = (page: Page) => page.getByText("¿Se te hace difícil? Hablá con alguien");
const field = (page: Page) => page.getByRole("textbox", { name: /^Mensaje para #/ });

async function openGroup(page: Page, baseURL: string, { christmas = true } = {}) {
  await logIn(page, await createAccount(baseURL, "Andrea Ayuda"));
  const res = await page.request.post("/api/groups", { data: { name: uniqueName("Nadie brinda solo") }, headers: { Origin: baseURL } });
  await expect(res).toBeOK();
  const id = (await res.json()).id as string;
  const config = await (await page.request.get("/api/config")).json();
  await page.route("**/api/config", (route) => route.fulfill({ json: { ...config, nochebuenaGroup: christmas ? id : "otro-grupo" } }));
  await page.goto(`/grupos/${id}`);
  await expect(field(page)).toBeVisible();
}

for (const theme of ["oscuro", "penumbra"]) {
  test(`La ayuda ocupa un renglón, se abre y deja llamar (${theme}, 375 px)`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
    const page = await context.newPage();
    try {
      await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
      await page.clock.setFixedTime(new Date("2026-12-24T15:30:00Z")); // 12:30 del 24 en Buenos Aires
      await openGroup(page, baseURL!);

      const call = page.getByRole("link", { name: "Llamar al 0800-999-0091" });
      await expect(page.locator(".chat.navidad")).toBeVisible();
      await expect(call).toBeHidden();
      const box = (await summary(page).boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(40);
      expect(box.height).toBeLessThan(50);
      await page.screenshot({ path: test.info().outputPath(`ayuda-cerrada-${theme}.png`) });

      await summary(page).tap();
      await expect(call).toBeVisible();
      await expect(call).toHaveAttribute("href", "tel:08009990091");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
      await page.screenshot({ path: test.info().outputPath(`ayuda-abierta-${theme}.png`) });

      // Mientras se escribe le deja el lugar al chat; después vuelve
      await field(page).tap();
      await expect(summary(page)).toBeHidden();
      await field(page).blur();
      await expect(summary(page)).toBeVisible();
    } finally {
      await context.close();
    }
  });
}

test("La ayuda no sale en otro grupo", async ({ page, baseURL }) => {
  await page.clock.setFixedTime(new Date("2026-12-25T00:30:00Z"));
  // Recién con esta respuesta se sabe cuál es el grupo: mirar antes daría bien siempre
  const config = page.waitForResponse("**/api/config");
  await openGroup(page, baseURL!, { christmas: false });
  await (await config).finished();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(summary(page)).toHaveCount(0);
});

test("La ayuda no sale después de Reyes", async ({ page, baseURL }) => {
  await page.clock.setFixedTime(new Date("2027-01-07T15:00:00Z"));
  await openGroup(page, baseURL!);
  await expect(summary(page)).toHaveCount(0);
});
