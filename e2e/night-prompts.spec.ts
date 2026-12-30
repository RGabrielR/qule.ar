import { expect, test, type Locator, type Page } from "@playwright/test";
import { NIGHT_PROMPTS, NIGHT_PROMPTS_END, nightPromptAt, promptQuote } from "../packages/shared/src/nightPrompts";
import { createAccount, logIn, uniqueName } from "./fixtures";

// Las consignas de "Nadie brinda solo" (packages/shared/src/nightPrompts.ts), en hora de Argentina (UTC-3).
// El servidor de pruebas no tiene NOCHEBUENA_GROUP_ID: /api/config se completa en el navegador.
const card = (page: Page) => page.getByRole("region", { name: /^Consigna del? / });

const quoting = (page: Page) => page.locator(".composer__reply");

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

/**
 * El servidor de verdad solo acepta citar una consigna en "Nadie brinda solo" (lo prueba night-prompt-quote.test.ts en
 * el API), y el de pruebas no tiene ese grupo: la cita se completa en el navegador. Devuelve las que se pidieron.
 * Va antes de abrir el grupo: el mensaje propio también llega por el socket, sin la cita, y a veces antes que la respuesta.
 */
async function citePrompts(page: Page) {
  const cited: string[] = [];
  const quotes = new Map<string, ReturnType<typeof promptQuote>>();
  type Message = { id: string; replyTo: unknown };
  await page.routeWebSocket("**/socket.io/**", (socket) => {
    const server = socket.connectToServer();
    server.onMessage((frame) => {
      if (typeof frame !== "string" || !frame.startsWith('42["group:message"')) socket.send(frame);
    });
  });
  const complete = (m: Message) => ({ ...m, replyTo: quotes.get(m.id) ?? m.replyTo });
  await page.route(/\/api\/groups\/[^/]+\/messages(\?.*)?$/, async (route) => {
    if (route.request().method() !== "POST") {
      const response = await route.fetch();
      const json = await response.json();
      return route.fulfill({ response, json: { ...json, messages: json.messages.map(complete) } });
    }
    const { replyToId, ...data } = route.request().postDataJSON();
    const response = await route.fetch({ postData: data });
    const json = await response.json();
    if (replyToId) {
      quotes.set(json.message.id, promptQuote(replyToId));
      cited.push(replyToId);
    }
    return route.fulfill({ response, json: { ...json, message: complete(json.message) } });
  });
  return cited;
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
      // Contestándola, la pregunta está citada donde se escribe y la tarjeta deja el lugar
      await expect(quoting(page)).toContainText("Respondele algo lindo a alguien que no conozcas");
      await expect(card(page)).toBeHidden();
      expect(await height(page.getByRole("log"))).toBeGreaterThan(150);
      await page.screenshot({ path: test.info().outputPath(`citando-${theme}.png`) });

      // La ✕ saca la cita al primer toque, con el teclado abierto, y la tarjeta queda en una línea
      await page.getByRole("button", { name: "Cancelar respuesta" }).tap();
      await expect(quoting(page)).toHaveCount(0);
      await field.tap();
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

for (const theme of ["oscuro", "penumbra"]) {
  test(`"Escribir" cita la consigna en el mensaje (${theme}, 375 px)`, async ({ page, baseURL }) => {
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    await page.clock.setFixedTime(new Date("2027-01-01T03:30:00Z")); // 00:30 del 1 en Buenos Aires
    const cited = await citePrompts(page);
    await openGroup(page, baseURL!);
    const question = "¡Feliz 2027! ¿Qué le pedís al año?";
    const field = page.getByRole("textbox", { name: /^Mensaje para #/ });

    await card(page).getByRole("button", { name: "Escribir" }).click();
    await expect(field).toBeFocused();
    await expect(quoting(page)).toContainText("Respondiendo a la consigna de las 12");
    await expect(quoting(page)).toContainText(question);
    await field.fill("Que sea más liviano");
    await field.press("Enter");
    await expect(quoting(page)).toHaveCount(0);

    const message = page.locator(".gmsg", { hasText: "Que sea más liviano" });
    await expect(message.locator(".quote")).toContainText(question);
    await expect.poll(() => cited).toEqual(["consigna:anio-nuevo"]);
    await page.reload();
    await expect(message.locator(".quote")).toContainText("Consigna de las 12");
    await expect(message.locator(".quote")).toContainText(question);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    await page.screenshot({ path: test.info().outputPath(`citada-${theme}.png`) });

    // Se puede sacar la cita y escribir igual
    await card(page).getByRole("button", { name: "Escribir" }).click();
    await page.getByRole("button", { name: "Cancelar respuesta" }).click();
    await field.fill("Hola a todo el mundo");
    await field.press("Enter");
    const plain = page.locator(".gmsg", { hasText: "Hola a todo el mundo" });
    await expect(plain).toBeVisible();
    await expect(plain.locator(".quote")).toHaveCount(0);
    await page.unrouteAll({ behavior: "wait" }); // que no quede un envío a medias al cerrar la página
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

test("El 31 desde que abre el grupo y el 1 hay consigna siempre, y a las 12 brinda por el año nuevo", () => {
  for (const [at, id] of [
    ["2026-12-31T12:00", "cancion-2026"], ["2026-12-31T13:59", "cancion-2026"], ["2026-12-31T14:00", "cabala"], ["2026-12-31T16:59", "cabala"], ["2026-12-31T19:00", "mascotas"], ["2026-12-31T23:59", "copa"],
    ["2027-01-01T00:00", "anio-nuevo"], ["2027-01-01T01:00", "deseo"], ["2027-01-01T23:59", "primer-dia"],
  ]) {
    expect(nightPromptAt(Date.parse(`${at}:00-03:00`)).prompt?.id).toBe(id);
  }
});

for (const [when, time, christmas] of [
  ["antes del 24", "2026-12-24T02:59:00Z", true],
  ["cuando termina el 1", "2027-01-02T03:00:00Z", true],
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
