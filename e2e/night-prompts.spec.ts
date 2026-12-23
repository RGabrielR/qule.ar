import { expect, test, type Locator, type Page } from "@playwright/test";
import { NIGHT_PROMPTS, NIGHT_PROMPTS_END, nightPromptAt } from "../apps/web/src/features/awareness/nightPrompts";
import { createAccount, logIn, uniqueName } from "./fixtures";

// Las consignas de "Nadie brinda solo" (features/awareness/nightPrompts.ts), en hora de Argentina (UTC-3).
// El servidor de pruebas no tiene NOCHEBUENA_GROUP_ID: /api/config se completa en el navegador.
const card = (page: Page) => page.getByRole("region", { name: /^Consigna del? / });

async function openGroup(page: Page, baseURL: string, { christmas = true } = {}) {
  await logIn(page, await createAccount(baseURL, "Andrea Consignas"));
  const res = await page.request.post("/api/groups", { data: { name: uniqueName("Nadie brinda solo") }, headers: { Origin: baseURL } });
  await expect(res).toBeOK();
  const id = (await res.json()).id as string;
  const config = await (await page.request.get("/api/config")).json();
  await page.route("**/api/config", (route) => route.fulfill({ json: { ...config, nochebuenaGroup: christmas ? id : "otro-grupo" } }));
  await page.goto(`/grupos/${id}`);
  await expect(page.getByRole("textbox", { name: /^Mensaje para #/ })).toBeVisible();
}

for (const theme of ["oscuro", "penumbra"]) {
  test(`La consigna del momento: escribir y cerrar solo esa (${theme}, 375 px)`, async ({ page, baseURL }) => {
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    await page.clock.setFixedTime(new Date("2026-12-25T00:30:00Z")); // 21:30 del 24 en Buenos Aires
    await openGroup(page, baseURL!);

    await expect(card(page)).toContainText("¿Vitel toné o ensalada rusa?");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    await page.screenshot({ path: test.info().outputPath(`consigna-${theme}.png`) });

    await card(page).getByRole("button", { name: "Escribir" }).click();
    await expect(page.getByRole("textbox", { name: /^Mensaje para #/ })).toBeFocused();

    await card(page).getByRole("button", { name: "Cerrar" }).click();
    await expect(card(page)).toHaveCount(0);
    await page.reload();
    await expect(page.locator(".chat.navidad")).toBeVisible();
    await expect(card(page)).toHaveCount(0);

    // La siguiente vuelve a aparecer
    await page.clock.setFixedTime(new Date("2026-12-25T01:00:00Z"));
    await page.reload();
    await expect(card(page)).toContainText("¿Qué canción ponés esta noche?");
  });
}

for (const theme of ["oscuro", "penumbra"]) {
  test(`En un celular chico, al escribir la consigna queda en una línea y se ve el chat (${theme})`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
    const page = await context.newPage();
    try {
      await page.addInitScript((value) => {
        localStorage.setItem("mortero:tema", value);
        localStorage.setItem("mortero:avisos-oculto", "1");
      }, theme);
      await page.clock.setFixedTime(new Date("2026-12-25T04:30:00Z")); // 1:30 del 25: la pregunta más larga
      await openGroup(page, baseURL!);
      const height = async (locator: Locator) => (await locator.boundingBox())!.height;
      const whole = await height(card(page));
      await card(page).getByRole("button", { name: "Escribir" }).tap();
      const field = page.getByRole("textbox", { name: /^Mensaje para #/ });
      await expect(field).toBeFocused();
      await page.setViewportSize({ width: 375, height: 667 - 260 }); // el teclado de un iPhone SE
      await expect(card(page).getByText("Respondele algo lindo a alguien que no conozcas")).toBeVisible();
      await expect(card(page).getByRole("button")).toHaveCount(0);
      expect(await height(card(page))).toBeLessThan(40);
      expect(await height(page.getByRole("log"))).toBeGreaterThan(150);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
      await page.screenshot({ path: test.info().outputPath(`escribiendo-${theme}.png`) });

      // Al dejar de escribir vuelve entera, con sus botones
      await page.setViewportSize({ width: 375, height: 667 });
      await field.blur();
      await expect(card(page).getByRole("button", { name: "Cerrar" })).toBeVisible();
      expect(await height(card(page))).toBe(whole);
    } finally {
      await context.close();
    }
  });
}

test("A las 12 la consigna cambia sola, sin recargar", async ({ page, baseURL }) => {
  await page.clock.install({ time: new Date("2026-12-25T02:59:00Z") }); // 23:59 del 24 en Buenos Aires
  await openGroup(page, baseURL!);
  await expect(card(page)).toContainText("Consigna de las 23 h");
  await page.clock.fastForward("01:01");
  await expect(card(page)).toContainText("¡Feliz Navidad! ¿Por qué brindás?");
});

test("Al terminar el 25 sigue la consigna del día", async ({ page, baseURL }) => {
  await page.clock.install({ time: new Date("2026-12-26T02:59:00Z") }); // 23:59 del 25 en Buenos Aires
  await openGroup(page, baseURL!);
  await expect(card(page)).toContainText("¿Qué sobró de anoche?");
  await page.clock.fastForward("01:01");
  await expect(card(page)).toContainText("Consigna del día");
  await expect(card(page)).toContainText("¿Qué plan tenés para el finde?");
});

test("Las consignas están en orden, sin repetir, y hay una distinta cada día del 26 al 30", () => {
  const starts = [...NIGHT_PROMPTS.map((p) => p.startsAt), NIGHT_PROMPTS_END].map((at) => Date.parse(at));
  expect(starts).toEqual([...new Set(starts)].sort((a, b) => a - b));
  expect(new Set(NIGHT_PROMPTS.map((p) => p.id)).size).toBe(NIGHT_PROMPTS.length);
  for (const [day, id] of [[26, "finde"], [27, "domingo"], [28, "inocentes"], [29, "lo-mejor"], [30, "el-31"]] as const) {
    for (const time of ["00:00:00", "23:59:59"]) {
      expect(nightPromptAt(Date.parse(`2026-12-${day}T${time}-03:00`)).prompt?.id).toBe(id);
    }
  }
});

test("El 24 hay consigna desde que abre el ingreso, también de día", () => {
  for (const [time, id] of [["00:00", "con-quien"], ["11:59", "con-quien"], ["12:00", "cocina"], ["17:00", "look"], ["19:59", "look"], ["20:00", "desde-donde"]]) {
    expect(nightPromptAt(Date.parse(`2026-12-24T${time}:00-03:00`)).prompt?.id).toBe(id);
  }
});

for (const [when, time, christmas] of [
  ["antes del 24", "2026-12-24T02:59:00Z", true],
  ["cuando termina el 30", "2026-12-31T03:00:00Z", true],
  ["en otro grupo", "2026-12-25T00:30:00Z", false],
] as const) {
  test(`No hay consigna ${when}`, async ({ page, baseURL }) => {
    await page.clock.setFixedTime(new Date(time));
    // Recién con esta respuesta se sabe cuál es el grupo: mirar antes daría bien siempre
    const config = page.waitForResponse("**/api/config");
    await openGroup(page, baseURL!, { christmas });
    await (await config).finished();
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    if (christmas) await expect(page.locator(".chat.navidad")).toBeVisible();
    await expect(card(page)).toHaveCount(0);
  });
}
