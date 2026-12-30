import { expect, test, type Page } from "@playwright/test";
import { createAccount, separateStart, signIn } from "./fixtures";

const LISTS = ["/api/groups", "/api/invites", "/api/conversations", "/api/toques/unseen"];

/** Lo que se pide desde acá, sin lo que quedó pendiente de la página en la que se inició sesión. */
async function watch(page: Page) {
  await page.goto("about:blank");
  const asked: string[] = [];
  page.on("request", (request) => { asked.push(new URL(request.url()).pathname); });
  return asked;
}

for (const path of ["/", "/cerca"]) test(`al abrir ${path}, grupos, invitaciones, bandeja y toques vienen en un solo pedido, después de la grilla`, async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Ana Apertura"));
  const asked = await watch(page);
  await page.goto(path);
  await expect.poll(() => asked.filter((p) => p === "/api/start").length).toBe(1);
  // Tiempo de sobra para que se pidiera algo más al conectarse en vivo
  await page.waitForTimeout(1_500);
  expect(asked.filter((p) => p === "/api/start")).toHaveLength(1);
  expect(asked.filter((p) => LISTS.includes(p))).toEqual([]);
  expect(asked.indexOf("/api/nearby")).toBeGreaterThan(-1);
  expect(asked.indexOf("/api/nearby")).toBeLessThan(asked.indexOf("/api/start"));

  // Los datos ya están: cambiar de pestaña no espera
  await page.getByRole("link", { name: "Grupos", exact: true }).click();
  await expect(page.getByRole("link", { name: /General/ }).first()).toBeVisible();
  expect(asked.filter((p) => LISTS.includes(p))).toEqual([]);
});

test("en un celular lento, la grilla también se pide primero", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Ana Lenta"));
  const asked = await watch(page);
  await (await page.context().newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: 6 });
  await page.goto("/");
  await expect.poll(() => asked.includes("/api/start")).toBe(true);
  expect(asked.indexOf("/api/nearby")).toBeGreaterThan(-1);
  expect(asked.indexOf("/api/nearby")).toBeLessThan(asked.indexOf("/api/start"));
});

test("sin conexión en vivo, los datos de la apertura llegan igual", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Ana Sin Vivo"));
  await page.route("**/socket.io/**", (route) => route.abort());
  await page.routeWebSocket("**/socket.io/**", () => {});
  const asked = await watch(page);
  await page.goto("/cerca");
  await expect.poll(() => asked.includes("/api/start"), { timeout: 6_000 }).toBe(true);
});

test("si el pedido junto falla, cada lista se pide sola", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Ana Separada"));
  await separateStart(page);
  const asked = await watch(page);
  await page.goto("/grupos");
  await expect(page.getByRole("link", { name: /General/ }).first()).toBeVisible();
  await expect.poll(() => LISTS.every((path) => asked.includes(path))).toBe(true);
});
