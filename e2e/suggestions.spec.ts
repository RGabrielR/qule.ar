import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

test("Se puede mandar una sugerencia desde Yo, y sin permiso no se lee el buzón", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Sole Sugerencias"));
  await page.getByRole("link", { name: "Yo", exact: true }).click();
  await page.getByRole("link", { name: "Sugerencias y errores" }).click();

  const send = page.getByRole("button", { name: "Mandar", exact: true });
  await page.getByRole("button", { name: "Una idea nueva" }).click();
  await page.getByLabel("Contanos").fill("corto");
  await expect(send).toBeDisabled();
  await page.getByLabel("Contanos").fill("Estaría bueno tener un modo claro");
  await send.click();
  await expect(page.getByText("¡Gracias!")).toBeVisible();

  expect((await page.request.get("/api/admin/suggestions")).status()).toBe(403);
});
