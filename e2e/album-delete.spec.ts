import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

test("se puede borrar una foto mientras se prepara la siguiente de la tanda", async ({ page, baseURL }) => {
  // Simula una foto que tarda en prepararse (por ejemplo, una HEIC grande o una de la nube) para que se note
  // el momento en que la foto anterior ya está subida y la siguiente todavía se está preparando.
  await page.addInitScript(() => {
    const decode = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = function () {
      if (!this.src.startsWith("blob:")) return decode.call(this);
      return new Promise((resolve, reject) => {
        setTimeout(() => decode.call(this).then(resolve, reject), 2000);
      });
    };
  });

  const owner = await createAccount(baseURL!, "Dueña Borra Tanda");
  await signIn(page, owner);
  await page.goto("/yo/editar");

  const privateInput = page.locator('input[type="file"][accept*="video"]');
  await privateInput.setInputFiles([
    { name: "una.png", mimeType: "image/png", buffer: pixel },
    { name: "dos.png", mimeType: "image/png", buffer: pixel },
  ]);
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Subir al álbum" }).click();

  const remove = page.getByRole("button", { name: "Borrar archivo" });
  await expect(remove).toBeVisible();
  // La segunda foto todavía se está preparando (el botón de agregar está bloqueado).
  await expect(page.getByRole("button", { name: "Agregar fotos y videos a Álbum privado" })).toBeDisabled();
  expect(await remove.isEnabled()).toBe(true);

  // La segunda foto abre su recorte; omitirla cierra la tanda.
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Omitir foto" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
