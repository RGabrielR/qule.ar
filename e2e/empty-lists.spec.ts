import { expect, test } from "@playwright/test";
import { createAccount, openProfile, signIn, uniqueName } from "./fixtures";

test("las listas vacías dicen por dónde seguir", async ({ page, baseURL }) => {
  const other = await createAccount(baseURL!, "Con Quien Hablo");
  await signIn(page, await createAccount(baseURL!, "Recién Llega"));

  await page.getByRole("link", { name: "Mensajes", exact: true }).click();
  await page.getByRole("link", { name: "Ver gente" }).click();
  await expect(page).toHaveURL(/\/cerca$/);

  await expect(await page.request.post("/api/groups", { data: { name: uniqueName("Alguno") }, headers: { Origin: baseURL! } })).toBeOK();
  await page.goto("/grupos?ver=todos&q=nadaquecoincida");
  await expect(page.getByText("No encontramos grupos con esos filtros")).toBeVisible();
  await page.getByRole("button", { name: "Ver todos los grupos" }).click();
  await expect(page.getByRole("searchbox", { name: "Buscar grupos" })).toHaveValue("");
  await expect(page.locator(".glist .gcard").first()).toBeVisible();

  await openProfile(page, other);
  await page.getByRole("button", { name: "Mandar mensaje" }).click();
  await page.getByRole("textbox", { name: /Mensaje/ }).fill("Hola");
  await page.getByRole("button", { name: "Mandar", exact: true }).click();
  await page.goto("/mensajes");
  await page.getByRole("searchbox", { name: "Buscar por nombre" }).fill("nadie se llama así");
  await expect(page.getByText("No hay conversaciones que coincidan.")).toBeVisible();
  await page.getByRole("button", { name: "Borrar búsqueda" }).click();
  await expect(page.getByRole("link", { name: `Ver perfil de ${other.name}` })).toBeVisible();
});
