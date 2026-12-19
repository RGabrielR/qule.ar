import { expect, test } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

test("buscar a alguien entre los integrantes y moderarlo desde el resultado", async ({ page, baseURL }) => {
  const owner = await createAccount(baseURL!, "Dueña Busca");
  await signIn(page, owner);
  const headers = { Origin: baseURL! };
  const created = await page.request.post("/api/groups", { data: { name: uniqueName("Grupo para buscar") }, headers });
  await expect(created).toBeOK();
  const { id } = await created.json();

  // Sumar decenas de cuentas es lento: la lista se simula con las mismas respuestas que da el API
  const people = Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, name: i === 39 ? "Rocío Última" : `Persona ${i}`, age: 30, photo: null, role: "member", joinedAt: new Date().toISOString() }));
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
  let changed = "";
  await page.route((url) => url.pathname === `/api/groups/${id}/members/p39`, async (route) => {
    changed = route.request().postData() ?? "";
    people[39]!.role = "moderator";
    await route.fulfill({ json: { ok: true } });
  });

  await page.goto(`/grupos/${id}/info`);
  const rows = page.locator(".members .member");
  await expect(rows).toHaveCount(25);
  const search = page.getByRole("searchbox", { name: "Buscar miembros por nombre" });
  await search.fill("rocío");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Rocío Última");
  await expect(page.getByRole("button", { name: "Ver más" })).toHaveCount(0);

  // Las opciones siguen andando, y al recargar la lista se mantiene la búsqueda
  await rows.getByRole("button", { name: "Opciones" }).click();
  await page.getByRole("menuitem", { name: "Hacer moderador" }).click();
  await expect(rows.locator(".pill--role")).toBeVisible();
  await expect(rows).toHaveCount(1);
  expect(changed).toContain("moderator");

  await search.fill("nadie así");
  await expect(page.getByText("Nadie con ese nombre.")).toBeVisible();
  await search.fill("");
  await expect(rows).toHaveCount(25);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
