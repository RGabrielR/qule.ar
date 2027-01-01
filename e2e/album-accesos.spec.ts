import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

test("Quién ve tus álbumes: cada persona en un renglón, con Quitar y Bloquear separados", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Comparte Álbum"));
  await page.route("**/api/album/grants", (route) => route.fulfill({ json: [
    { id: "persona-1", name: "Maximiliano Alejandro de los Santos", photo: null, albumId: "a1", albumName: "Vacaciones en la costa", expiresAt: null },
    { id: "persona-2", name: "Ana", photo: null, albumId: "a1", albumName: "Álbum", expiresAt: null },
  ] }));
  await page.goto("/yo/editar");
  const rows = page.locator(".grants li");
  await expect(rows).toHaveCount(2);
  for (const row of await rows.all()) {
    const name = (await row.getByRole("link").boundingBox())!;
    const remove = (await row.getByRole("button", { name: /^Quitarle/ }).boundingBox())!;
    const block = (await row.getByRole("button", { name: "Bloquear" }).boundingBox())!;
    // En el mismo renglón, sin pisarse y con lugar para el dedo
    expect(name.x + name.width).toBeLessThanOrEqual(remove.x);
    expect(block.x - (remove.x + remove.width)).toBeGreaterThanOrEqual(12);
    expect(Math.abs(remove.y - block.y)).toBeLessThan(2);
    expect(remove.height).toBeGreaterThanOrEqual(44);
    expect(block.x + block.width).toBeLessThanOrEqual(375);
  }
});
