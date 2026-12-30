import { expect, request, test, type Page } from "@playwright/test";
import { createAccount, openProfile, signIn } from "./fixtures";

type Account = Awaited<ReturnType<typeof createAccount>>;
const KEY = "mortero:respuestas-aprendidas";
const MINE = "Todo piola, ¿vos qué onda?";

const row = (page: Page) => page.getByRole("group", { name: "Respuestas sugeridas" });
/** Vienen apagadas: se prenden como lo hace Configuración. */
const turnOn = (page: Page) => page.evaluate(() => localStorage.setItem("mortero:respuestas-sugeridas", "si"));
const saved = (page: Page) => page.evaluate((key) => localStorage.getItem(key), KEY);

/** `other` le escribe a quien está en `page`, que le contesta `reply`. Deja abierta esa charla. */
async function exchange(page: Page, baseURL: string, other: Account, message: string, reply?: string) {
  await page.goto("/");
  await openProfile(page, other);
  await page.getByRole("button", { name: "Mandar mensaje" }).click();
  await expect(page).toHaveURL(/\/mensajes\/[^/]+$/);
  const api = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL } });
  await expect(await api.post("/api/auth/sign-in/email", { data: { email: other.email, password: other.password } })).toBeOK();
  await expect(await api.post(`/api/conversations/${page.url().split("/").pop()}/messages`, { data: { body: message } })).toBeOK();
  await api.dispose();
  await expect(page.locator(".bubble").last()).toContainText(message);
  if (!reply) return;
  await page.getByRole("textbox", { name: "Mensaje" }).fill(reply);
  await page.getByRole("button", { name: "Mandar", exact: true }).click();
  await expect(page.locator(".bubble--mine").last()).toContainText(reply);
}

async function teach(page: Page, baseURL: string) {
  const [sol, luz, mar] = [await createAccount(baseURL, "Sol Aprende"), await createAccount(baseURL, "Luz Aprende"), await createAccount(baseURL, "Mar Aprende")];
  await exchange(page, baseURL, sol, "hola, cómo estás?", MINE);
  await exchange(page, baseURL, luz, "cómo andás?", MINE);
  expect(await saved(page)).not.toContain("piola");
  await exchange(page, baseURL, mar, "qué tal?", MINE);
  expect(await saved(page)).toContain(MINE);
}

test("sugiere lo que repetís y se borra desde Configuración", async ({ page, baseURL }) => {
  const ana = await createAccount(baseURL!, "Ana Aprende");
  const tomi = await createAccount(baseURL!, "Tomi Aprende");
  await signIn(page, ana);
  await turnOn(page);
  const sent: string[] = [];
  page.on("request", (r) => { const body = r.postData(); if (body) sent.push(body); });
  await teach(page, baseURL!);
  await exchange(page, baseURL!, tomi, "hola! cómo va?");
  await expect(row(page).getByRole("button")).toHaveText([MINE, "Todo bien, ¿vos qué tal?", "Bien, ¿vos?"]);
  // Al servidor solo fueron los tres mensajes, no lo que se aprendió
  expect(sent.filter((body) => body.includes("piola"))).toHaveLength(3);
  expect(sent.filter((body) => body.includes("comoEstas") || body.includes("habits"))).toEqual([]);

  await page.goto("/yo/configuracion");
  await page.getByRole("button", { name: "Borrar lo que aprendieron" }).click();
  await expect(page.getByText("Listo, se borró lo que aprendieron.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Borrar lo que aprendieron" })).toHaveCount(0);
  expect(await saved(page)).toBeNull();
});

test("se borra al cerrar sesión y no pasa a otra cuenta", async ({ page, baseURL }) => {
  const ana = await createAccount(baseURL!, "Ana Cierra");
  await signIn(page, ana);
  await turnOn(page);
  await teach(page, baseURL!);
  const habits = await saved(page);
  await page.goto("/yo/configuracion");
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeVisible();
  expect(await saved(page)).toBeNull();

  // Aunque quedara guardado lo de otra cuenta, no se usa
  const beto = await createAccount(baseURL!, "Beto Otro");
  const tomi = await createAccount(baseURL!, "Tomi Otro");
  await signIn(page, beto);
  await turnOn(page);
  await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [KEY, habits]);
  await exchange(page, baseURL!, tomi, "cómo estás?");
  await expect(row(page).getByRole("button").first()).toHaveText("Todo bien, ¿vos qué tal?");
  await expect(row(page)).not.toContainText("piola");
});

test("se borra al borrar la cuenta", async ({ page, baseURL }) => {
  const ana = await createAccount(baseURL!, "Ana Borra");
  await signIn(page, ana);
  await turnOn(page);
  await teach(page, baseURL!);
  await page.goto("/yo/configuracion");
  await page.getByRole("button", { name: "Borrar mi cuenta" }).click();
  await page.getByRole("textbox", { name: "Escribí borrar para confirmar" }).fill("borrar");
  await page.getByRole("button", { name: "Borrar mi cuenta" }).click();
  await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeVisible();
  expect(await saved(page)).toBeNull();
});

test("no guarda datos ni aprende con las sugerencias apagadas", async ({ page, baseURL }) => {
  const ana = await createAccount(baseURL!, "Ana Cuida");
  const sol = await createAccount(baseURL!, "Sol Cuida");
  await signIn(page, ana);
  await turnOn(page);
  await exchange(page, baseURL!, sol, "cómo estás?", "Bien, escribime al 1155554444");
  await exchange(page, baseURL!, sol, "qué buscás?", "todo bien");
  expect(await saved(page)).toBeNull();
  await page.evaluate(() => localStorage.removeItem("mortero:respuestas-sugeridas"));
  await exchange(page, baseURL!, sol, "cómo estás?", MINE);
  expect(await saved(page)).toBeNull();
});
