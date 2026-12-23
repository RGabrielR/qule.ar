import { expect, test } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

test("volver del perfil de alguien que se buscó en el grupo deja la búsqueda, y abrir de nuevo empieza sin ella", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Busca Y Vuelve"));
  const { user } = await (await page.request.get("/api/me")).json();
  const created = await page.request.post("/api/groups", { data: { name: uniqueName("Buscar y volver") }, headers: { Origin: baseURL! } });
  const { id } = await created.json();
  const people = Array.from({ length: 40 }, (_, i) => ({ id: i === 39 ? user.id : `p${i}`, name: i === 39 ? "Rocío Última" : `Persona ${i}`, age: 30, photo: null, role: "member", joinedAt: new Date().toISOString() }));
  await page.route((url) => url.pathname === `/api/groups/${id}`, async (route) => {
    const info = await (await route.fetch()).json();
    await route.fulfill({ json: { ...info, memberCount: people.length } });
  });
  await page.route((url) => url.pathname === `/api/groups/${id}/members`, async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const found = people.filter((p) => p.name.toLowerCase().includes((params.get("q") ?? "").toLowerCase()));
    const offset = Number(params.get("offset") ?? 0);
    await route.fulfill({ json: { members: found.slice(offset, offset + 25), nextOffset: found.length > offset + 25 ? offset + 25 : null } });
  });

  await page.goto(`/grupos/${id}`);
  await page.locator(`a[href="/grupos/${id}/info"]`).first().click();
  const rows = page.locator(".members .member");
  const search = page.getByRole("searchbox", { name: "Buscar miembros por nombre" });
  await expect(rows).toHaveCount(25);
  await search.fill("rocío");
  await expect(rows).toHaveCount(1);
  await rows.getByText("Rocío Última").click();
  await expect(page).toHaveURL(/\/perfil\//);
  await page.goBack();
  await expect(search).toHaveValue("rocío");
  await expect(rows).toHaveCount(1);

  // Al salir y entrar de nuevo, la lista está entera
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/grupos/${id}$`));
  await page.locator(`a[href="/grupos/${id}/info"]`).first().click();
  await expect(search).toHaveValue("");
  await expect(rows).toHaveCount(25);
});
