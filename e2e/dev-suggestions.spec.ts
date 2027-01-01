import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

const id = "00000000-0000-4000-8000-000000000001";

test("El link del PR pide entrar, vuelve a la sugerencia y deja tomarla", async ({ page, baseURL }) => {
  await page.addInitScript(() => localStorage.setItem("mortero:avisos-oculto", String(Date.now())));
  const account = await createAccount(baseURL!, "Dani Devs");
  let access = ["dev"];
  await page.route((url) => url.pathname === "/api/me", async (route) => {
    const response = await route.fetch();
    const me = await response.json();
    await route.fulfill({ response, json: response.ok() ? { ...me, user: { ...me.user, access } } : me });
  });
  const item = { id, kind: "idea", title: "Un modo claro", body: "Estaría bueno un modo claro\npara usar de día", createdAt: new Date().toISOString(), doneAt: null as string | null, assignee: null as string | null, mine: false };
  await page.route((url) => url.pathname.startsWith("/api/devs/"), async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/key")) return route.fulfill({ json: { expiresAt: null } });
    if (path.endsWith("/take")) Object.assign(item, { assignee: "Dani", mine: true });
    if (path.endsWith("/done")) item.doneAt = new Date().toISOString();
    return route.fulfill({ json: path === "/api/devs/suggestions" ? { open: item.doneAt ? [] : [item], done: item.doneAt ? [item] : [] } : item });
  });

  await page.goto(`/devs/${id}`);
  await page.getByRole("textbox", { name: "Email" }).fill(account.email);
  await page.getByLabel("Contraseña", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Un modo claro" })).toBeVisible();
  await expect(page).toHaveURL(`${baseURL}/devs/${id}`);

  await page.getByRole("button", { name: "La hago yo" }).click();
  await expect(page.getByText("La estás haciendo vos")).toBeVisible();
  await page.getByRole("button", { name: "Copiar link para el PR" }).click();
  await expect(page.getByRole("button", { name: "Copiado" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Borrar la sugerencia" })).toHaveCount(0);

  await page.getByRole("button", { name: "Volver" }).click();
  await expect(page.getByRole("region", { name: "En curso" }).getByRole("link", { name: /Un modo claro/ })).toBeVisible();
  await expect(page.getByText("Ahora no tiene acceso.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  // Sin permisos del equipo, el link no abre nada
  access = [];
  await page.goto(`/devs/${id}`);
  await expect(page).toHaveURL(`${baseURL}/cerca`);
});

test("El link de la terminal pide entrar, muestra el código y autoriza al agente", async ({ page, baseURL }) => {
  await page.addInitScript(() => localStorage.setItem("mortero:avisos-oculto", String(Date.now())));
  const account = await createAccount(baseURL!, "Dora Devs");
  await page.route((url) => url.pathname === "/api/me", async (route) => {
    const response = await route.fetch();
    const me = await response.json();
    await route.fulfill({ response, json: response.ok() ? { ...me, user: { ...me.user, access: ["dev"] } } : me });
  });
  const hash = "a1b2c3d4" + "0".repeat(56);
  const sent: unknown[] = [];
  await page.route((url) => url.pathname === "/api/devs/key", (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { expiresAt: new Date(Date.now() + 86_400_000).toISOString() } });
  });

  await page.goto(`/devs/autorizar/${hash}`);
  await page.getByRole("textbox", { name: "Email" }).fill(account.email);
  await page.getByLabel("Contraseña", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByText("A1B2-C3D4", { exact: true })).toBeVisible();
  expect(sent).toEqual([]);
  await page.getByRole("button", { name: "Autorizar por un día" }).click();
  await expect(page.getByText(/Tu agente tiene acceso hasta el/)).toBeVisible();
  expect(sent).toEqual([{ hash }]);
});

test("Moderación pasa una sugerencia a devs aunque falte configurar GitHub", async ({ page, baseURL }) => {
  await page.addInitScript(() => localStorage.setItem("mortero:avisos-oculto", String(Date.now())));
  await signIn(page, await createAccount(baseURL!, "Edi Editora"));
  await page.route((url) => url.pathname === "/api/me", async (route) => {
    const me = await (await route.fetch()).json();
    await route.fulfill({ json: { ...me, user: { ...me.user, isAdmin: true, access: ["suggestions"] } } });
  });
  await page.route((url) => url.pathname === "/api/admin/stats", (route) =>
    route.fulfill({ json: { users: 10, groups: 2, openReports: 0, suspended: 0, openAppeals: 0 } }));
  let sent: unknown = null;
  await page.route((url) => url.pathname.startsWith("/api/admin/suggestions"), async (route) => {
    if (route.request().method() === "POST") {
      expect(new URL(route.request().url()).pathname).toBe(`/api/admin/suggestions/${id}/devs`);
      sent = route.request().postDataJSON();
      return route.fulfill({ json: { ok: true } });
    }
    const old = { id: "vieja", kind: "idea", body: "De antes del aviso", aiNotice: false, createdAt: new Date().toISOString() };
    const pending = sent ? [] : [{ ...old, id, body: "Lo pide Juan: un modo claro", aiNotice: true }, old];
    return route.fulfill({ json: { pending, total: pending.length, canManage: true, published: [], githubReady: false } });
  });

  await page.goto("/admin");
  // La de antes del aviso de IA se puede revisar, pero no pasar a devs
  const old = page.getByRole("listitem").filter({ hasText: "Se mandó antes del aviso de IA" });
  await old.getByRole("button", { name: "Revisar", exact: true }).click();
  await old.getByLabel("Título").fill("De antes");
  await expect(old.getByRole("button", { name: "Pasar a devs" })).toBeDisabled();
  await old.getByRole("button", { name: "Cancelar" }).click();

  const review = page.getByRole("button", { name: "Revisar", exact: true }).first();
  await expect(review).toBeVisible();
  const missing = page.getByText(/falta configurarlo en el servidor/);
  await expect(missing).toHaveCount(0);
  await review.click();
  await expect(missing).toBeVisible();
  await page.getByLabel("Título").fill("Un modo claro");
  await page.getByLabel("Texto que se comparte").fill("Agregar un modo claro");
  await expect(page.getByRole("button", { name: "Publicar en GitHub" })).toBeDisabled();
  await page.getByRole("button", { name: "Pasar a devs" }).click();
  await expect(page.getByText("No hay sugerencias para revisar.")).toBeVisible();
  expect(sent).toEqual({ title: "Un modo claro", body: "Agregar un modo claro" });
});
