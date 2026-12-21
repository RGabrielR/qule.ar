import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 } });

test("con una edad imposible se corrige la fecha una vez; con una posible, queda fija", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Corina Edad"));
  await page.goto("/yo/editar");
  await expect(page.getByText("La edad no se puede cambiar. Si está mal, escribinos a privacidad@qule.ar.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Corregí tu edad" })).toHaveCount(0);

  // Una cuenta de antes de que hubiera un tope: hoy no se puede crear, así que se simula desde /api/me
  let birthdate = "0199-01-01";
  await page.route((url) => url.pathname === "/api/me", async (route) => {
    const me = await (await route.fetch()).json();
    await route.fulfill({ json: { ...me, profile: { ...me.profile, birthdate, age: birthdate === "0199-01-01" ? 1827 : 36 } } });
  });
  await page.route("**/api/me/birthdate", async (route) => {
    birthdate = route.request().postDataJSON().birthdate;
    await route.fulfill({ json: { age: 36 } });
  });
  await page.goto("/yo");
  await page.getByRole("link", { name: "Corregila acá" }).click();
  const save = page.getByRole("button", { name: "Guardar la fecha" });
  await expect(save).toBeDisabled();
  await page.getByLabel("Fecha de nacimiento").fill("1990-01-01");
  await save.click();
  await expect(page.getByRole("heading", { name: "Corregí tu edad" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Sobre vos 36 años" })).toBeVisible();
  expect(birthdate).toBe("1990-01-01");
});
