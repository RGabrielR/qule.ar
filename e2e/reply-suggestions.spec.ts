import { expect, request, test, type APIRequestContext, type Page } from "@playwright/test";
import { createAccount, openProfile, signIn } from "./fixtures";

type Account = Awaited<ReturnType<typeof createAccount>>;

/** Vienen apagadas: acá se prenden como lo hace Configuración, salvo que ya se haya elegido en la prueba. */
const turnOn = (page: Page) => page.addInitScript(() => {
  if (sessionStorage.getItem("prendidas")) return;
  sessionStorage.setItem("prendidas", "1");
  localStorage.setItem("mortero:respuestas-sugeridas", "si");
});

/** Ana abre un chat con Sol; Sol le escribe por el API desde su propia sesión. */
async function openChat(page: Page, baseURL: string, { on = true } = {}) {
  if (on) await turnOn(page);
  const ana = await createAccount(baseURL, "Ana Sugerida");
  const sol = await createAccount(baseURL, "Sol Sugerida");
  await signIn(page, ana);
  await openProfile(page, sol);
  await page.getByRole("button", { name: "Mandar mensaje" }).click();
  await expect(page).toHaveURL(/\/mensajes\/[^/]+$/);
  const id = page.url().split("/").pop()!;
  const other = await session(baseURL, sol);
  return { other, say: (body: string) => say(other, id, body) };
}

async function session(baseURL: string, account: Account) {
  const api = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL } });
  await expect(await api.post("/api/auth/sign-in/email", { data: { email: account.email, password: account.password } })).toBeOK();
  return api;
}

async function say(api: APIRequestContext, conversationId: string, body: string) {
  await expect(await api.post(`/api/conversations/${conversationId}/messages`, { data: { body } })).toBeOK();
}

const row = (page: Page) => page.getByRole("group", { name: "Respuestas sugeridas" });
const field = (page: Page) => page.getByRole("textbox", { name: "Mensaje" });
const bubbleTop = async (page: Page, text: string) => (await page.locator(".bubble", { hasText: text }).last().boundingBox())!.y;

test("una sugerencia va al campo para editarla y nunca se manda sola", async ({ page, baseURL }) => {
  const { say } = await openChat(page, baseURL!);
  await expect(row(page)).toHaveCount(0);
  await say("hola, ¿cómo estás?");
  await expect(row(page).getByRole("button")).toHaveText(["Todo bien, ¿vos qué tal?", "Bien, ¿vos?", "Acá ando, tranqui. ¿Y vos?"]);

  let sent = 0;
  page.on("request", (r) => { if (r.method() === "POST" && r.url().endsWith("/messages")) sent++; });
  await row(page).getByRole("button", { name: "Todo bien, ¿vos qué tal?" }).click();
  await expect(field(page)).toHaveValue("Todo bien, ¿vos qué tal?");
  // Sin editarla todavía, se puede cambiar por otra
  await row(page).getByRole("button", { name: "Bien, ¿vos?" }).click();
  await expect(field(page)).toHaveValue("Bien, ¿vos?");
  await expect(row(page).getByRole("button", { name: "Bien, ¿vos?" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".bubble--mine")).toHaveCount(0);
  expect(sent).toBe(0);

  await field(page).press("End");
  await field(page).pressSequentially(" Todo tranqui");
  await page.getByRole("button", { name: "Mandar", exact: true }).click();
  await expect(page.locator(".bubble--mine")).toContainText("Bien, ¿vos? Todo tranqui");
  await expect(row(page)).toHaveCount(0);
});

test("no pisa lo que estás escribiendo ni mueve la charla", async ({ page, baseURL }) => {
  const { say } = await openChat(page, baseURL!);
  for (let i = 0; i < 12; i++) await say(`Mensaje número ${i}\ncon dos renglones`);
  await expect(page.locator(".bubble")).toHaveCount(12);
  await field(page).fill("hola");
  await page.getByRole("button", { name: "Mandar", exact: true }).click();
  await expect(page.locator(".bubble--mine")).toHaveCount(1);
  await say("cómo andás?");
  await expect(row(page)).toBeVisible();

  // No tapa el último mensaje ni el campo
  const last = (await page.locator(".bubble", { hasText: "cómo andás?" }).boundingBox())!;
  const box = (await row(page).boundingBox())!;
  const composer = (await page.locator(".composer").boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(last.y + last.height);
  expect(box.y + box.height).toBeLessThanOrEqual(composer.y + 1);

  const before = await bubbleTop(page, "cómo andás?");
  await field(page).fill("Estoy");
  await expect(row(page)).toBeHidden();
  expect(await bubbleTop(page, "cómo andás?")).toBe(before);
  await field(page).fill("");
  await expect(row(page)).toBeVisible();
  expect(await bubbleTop(page, "cómo andás?")).toBe(before);

  // Llega otro mensaje mientras escribís: el borrador queda igual
  await field(page).fill("Estoy por");
  await say("qué contás?");
  await expect(page.locator(".bubble", { hasText: "qué contás?" })).toBeVisible();
  await expect(field(page)).toHaveValue("Estoy por");
  await expect(row(page)).toBeHidden();
});

test("se desliza de costado sin correr la pantalla", async ({ page, baseURL }) => {
  const { say } = await openChat(page, baseURL!);
  await say("cómo estás?");
  await expect(row(page)).toBeVisible();
  const size = await row(page).evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth, page: document.documentElement.scrollWidth, window: innerWidth }));
  expect(size.scroll).toBeGreaterThan(size.client);
  expect(size.page).toBe(size.window);
  const options = row(page).getByRole("button");
  await expect(options.first()).toBeInViewport({ ratio: 1 });
  await row(page).evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
  await expect(options.last()).toBeInViewport({ ratio: 1 });
  for (const option of await options.all()) expect((await option.boundingBox())!.height).toBeGreaterThanOrEqual(40);
});

test("con el teclado: se elige con Enter y el foco queda en el campo", async ({ page, baseURL }) => {
  const { say } = await openChat(page, baseURL!);
  await say("gracias!");
  await row(page).getByRole("button", { name: "De nada" }).focus();
  await page.keyboard.press("Tab");
  await expect(row(page).getByRole("button", { name: "No hay de qué" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue("No hay de qué");
  await expect(page.locator(".bubble--mine")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.locator(".bubble--mine")).toContainText("No hay de qué");
});

test("si no hay una buena sugerencia no aparece nada", async ({ page, baseURL }) => {
  const { say } = await openChat(page, baseURL!);
  for (const body of ["hola, tenés lugar?", "cuántos años tenés?", "mandame foto"]) {
    await say(body);
    await expect(page.locator(".bubble", { hasText: body })).toBeVisible();
    await expect(row(page)).toHaveCount(0);
  }
});

test("vienen apagadas, y se prenden y se apagan en Configuración", async ({ page, baseURL }) => {
  const { say } = await openChat(page, baseURL!, { on: false });
  const chat = page.url();
  await say("hola");
  await expect(page.locator(".bubble", { hasText: "hola" })).toBeVisible();
  await expect(row(page)).toHaveCount(0);
  await page.goto("/yo/configuracion");
  const toggle = page.getByRole("switch", { name: "Respuestas sugeridas" });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await page.goto(chat);
  await expect(row(page)).toBeVisible();
  await page.goto("/yo/configuracion");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await page.goto(chat);
  await expect(page.locator(".bubble", { hasText: "hola" })).toBeVisible();
  await expect(row(page)).toHaveCount(0);
});

test.describe("con el dedo", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("tocar una sugerencia no abre el teclado si estaba cerrado, ni lo cierra si estaba abierto", async ({ page, baseURL }) => {
    const { say } = await openChat(page, baseURL!);
    await say("cómo va?");
    await row(page).getByRole("button", { name: "Bien, ¿vos?" }).tap();
    await expect(field(page)).toHaveValue("Bien, ¿vos?");
    await expect(field(page)).not.toBeFocused();
    await field(page).fill("");
    await field(page).tap();
    await row(page).getByRole("button", { name: "Bien, ¿vos?" }).tap();
    await expect(field(page)).toHaveValue("Bien, ¿vos?");
    await expect(field(page)).toBeFocused();
  });
});
