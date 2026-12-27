import { expect, request, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

test("Volver desde un grupo deja la búsqueda y la pestaña como estaban", async ({ page, baseURL }) => {
  const owner = await createAccount(baseURL!, "Dueña Vuelta");
  const viewer = await createAccount(baseURL!, "Visita Vuelta");
  const word = `Vuelta${owner.email.slice(0, 6)}`;

  const api = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  try {
    await expect(await api.post("/api/auth/sign-in/email", { data: { email: owner.email, password: owner.password } })).toBeOK();
    await expect(await api.post("/api/groups", { data: { name: `Club ${word}`, description: "Para probar el volver" } })).toBeOK();
  } finally {
    await api.dispose();
  }

  await signIn(page, viewer);
  await page.getByRole("link", { name: "Grupos", exact: true }).click();
  await page.getByRole("tab", { name: "Todos los grupos" }).click();
  await page.getByRole("searchbox", { name: "Buscar grupos" }).fill(word);
  await expect(page).toHaveURL(new RegExp(`q=${word}`));

  await page.getByRole("link", { name: new RegExp(`Club ${word}`) }).click();
  await expect(page).toHaveURL(/\/grupos\/[^/?]+/);
  await page.getByRole("button", { name: /^Volver/ }).first().click();

  await expect(page.getByRole("tab", { name: "Todos los grupos" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("searchbox", { name: "Buscar grupos" })).toHaveValue(word);
  await expect(page.getByRole("link", { name: new RegExp(`Club ${word}`) })).toBeVisible();
});

test("Volver a la lista de grupos recupera el scroll", async ({ page, baseURL }) => {
  const viewer = await createAccount(baseURL!, "Scroll Vuelta");
  await page.setViewportSize({ width: 375, height: 500 });
  // Una lista fija: con la del servidor, el largo depende de qué otras pruebas ya crearon grupos
  const groups = Array.from({ length: 40 }, (_, i) => ({
    id: `demo-${i}`, name: `Grupo ${i + 1}`, description: "Un grupo de prueba", photo: null, isGeneral: false, tags: [], members: 100 - i, role: null,
  }));
  await page.route(/\/api\/groups\/all\?/, (route) => route.fulfill({ json: { groups, nextOffset: null } }));
  await signIn(page, viewer);
  await page.getByRole("link", { name: "Grupos", exact: true }).click();
  await page.getByRole("tab", { name: "Todos los grupos" }).click();
  await expect(page.getByText("Grupo 40", { exact: true })).toBeAttached();

  // Con la lista bajada, ir a Mensajes y volver a Grupos
  const scrolled = await page.locator(".page").evaluate((el) => {
    el.scrollTop = 1200;
    el.dispatchEvent(new Event("scroll"));
    return el.scrollTop;
  });
  expect(scrolled).toBe(1200);
  await page.getByRole("link", { name: "Mensajes", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Mensajes" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("tab", { name: "Todos los grupos" })).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => page.locator(".page").evaluate((el) => el.scrollTop)).toBe(scrolled);
});
