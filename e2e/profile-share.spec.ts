import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });

async function shareMine(page: Page, origin: string) {
  const owner = await createAccount(origin, "Fede Compartido");
  await signIn(page, owner);
  const { user } = await (await page.request.get("/api/me")).json();
  await page.goto("/yo");
  await page.getByRole("button", { name: "Compartir mi perfil", exact: true }).tap();
  return { owner, id: user.id as string, url: new URL(`/perfil/${user.id}`, origin).href };
}

test("comparte mi perfil con el sistema, y quien lo abre llega después de entrar", async ({ page, browser, baseURL }) => {
  const origin = baseURL!;
  const account = await createAccount(origin, "Sol Visitante");
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", {
      value: async (data: ShareData) => {
        sessionStorage.setItem("test:share", JSON.stringify({ ...data, active: navigator.userActivation.isActive }));
      },
    });
  });
  const { owner, id, url } = await shareMine(page, origin);
  // El link no lleva el nombre ni otro dato de la persona
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem("test:share") ?? "null")))
    .toEqual({ title: "Mi perfil en qule.ar", url, active: true });

  const visitor = await browser.newPage({ baseURL, viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  try {
    await visitor.goto(url);
    await expect(visitor).toHaveURL(new URL(`/entrar?perfil=${id}`, origin).href);
    // Sin cuenta no se ve nada del perfil
    await expect(visitor.getByText(owner.name)).toHaveCount(0);
    await visitor.reload();
    await visitor.getByRole("textbox", { name: "Email", exact: true }).fill(account.email);
    await visitor.getByLabel("Contraseña", { exact: true }).fill(account.password);
    await visitor.getByRole("button", { name: "Entrar", exact: true }).tap();
    await expect(visitor).toHaveURL(url);
    await expect(visitor.getByRole("heading", { name: new RegExp(owner.name) })).toBeVisible();
    await expect(visitor.getByRole("button", { name: "Mandar mensaje", exact: true })).toBeVisible();
  } finally {
    await visitor.close();
  }
});

test("copia el enlace cuando hace falta, y quien se registra llega al perfil", async ({ page, browser, baseURL }) => {
  const origin = baseURL!;
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: undefined });
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (url: string) => sessionStorage.setItem("test:clipboard", url) },
    });
  });
  const { owner, id, url } = await shareMine(page, origin);
  await expect(page.getByRole("status").getByText("Enlace copiado.", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("test:clipboard"))).toBe(url);

  const visitor = await browser.newPage({ baseURL, viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  try {
    await visitor.goto(url);
    await visitor.getByRole("tab", { name: "Crear cuenta", exact: true }).tap();
    await visitor.getByRole("textbox", { name: "Nombre", exact: true }).fill("Luz Enlace");
    await visitor.getByRole("textbox", { name: "Email", exact: true }).fill(`${randomUUID()}@example.test`);
    await visitor.getByLabel("Contraseña", { exact: true }).fill(randomUUID());
    await visitor.getByRole("button", { name: "Crear cuenta", exact: true }).tap();
    await expect(visitor).toHaveURL(new URL(`/bienvenida?perfil=${id}`, origin).href);
    await visitor.getByLabel(/Fecha de nacimiento/).fill("1990-01-01");
    await visitor.getByRole("checkbox", { name: /Confirmo que tengo 18/ }).check();
    await visitor.getByRole("button", { name: "Leer los Términos y condiciones" }).tap();
    await visitor.getByRole("checkbox", { name: /Leí los Términos/ }).check();
    await visitor.getByRole("button", { name: "Entrar a qule.ar", exact: true }).tap();
    await expect(visitor).toHaveURL(url);
    await expect(visitor.getByRole("heading", { name: new RegExp(owner.name) })).toBeVisible();
  } finally {
    await visitor.close();
  }
});

test("un destino inventado en la dirección no lleva a ningún otro lado", async ({ page, baseURL }) => {
  const account = await createAccount(baseURL!, "Teo Destino");
  await page.goto(`/entrar?perfil=${encodeURIComponent("../../otro-sitio.com")}`);
  await page.getByRole("textbox", { name: "Email", exact: true }).fill(account.email);
  await page.getByLabel("Contraseña", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Entrar", exact: true }).tap();
  await expect(page).toHaveURL(new URL("/cerca", baseURL).href);
});
