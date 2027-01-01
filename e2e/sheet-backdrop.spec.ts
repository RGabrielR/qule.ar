import { expect, request, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

// Issue #522: al seleccionar texto arrastrando dentro de una hoja y soltar afuera, la hoja se cerraba
test("una hoja no se cierra al seleccionar texto y soltar afuera; tocar el fondo la sigue cerrando", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const me = await createAccount(baseURL!, "Mira Hoja");
  const other = await createAccount(baseURL!, "Otra Hoja");
  const api = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  await expect(await api.post("/api/auth/sign-in/email", { data: { email: other.email, password: other.password } })).toBeOK();
  const otherId = (await (await api.get("/api/me")).json()).user.id as string;
  await api.dispose();
  await page.addInitScript(() => localStorage.setItem("mortero:avisos-oculto", String(Date.now())));
  await signIn(page, me);

  await page.goto(`/perfil/${otherId}`);
  await page.getByRole("button", { name: "Reportar" }).click();
  const dialog = page.getByRole("dialog");
  const details = dialog.getByRole("textbox", { name: "Contanos qué pasó" });
  await details.fill("Me mandó mensajes insistentes después de que le dije que no");

  // Arrastrar desde adentro del texto hasta el fondo, como al seleccionar para reemplazarlo
  const box = (await details.boundingBox())!;
  // La hoja y no el diálogo, que ocupa toda la pantalla (ver ModalSheet)
  const sheet = (await dialog.locator(".sheet").boundingBox())!;
  await page.mouse.move(box.x + box.width - 10, box.y + 12);
  await page.mouse.down();
  await page.mouse.move(box.x + 10, box.y + 12, { steps: 5 });
  await page.mouse.move(sheet.x + sheet.width + 40, sheet.y + 20, { steps: 5 });
  await page.mouse.up();
  await expect(dialog).toBeVisible();
  await expect(details).toHaveValue("Me mandó mensajes insistentes después de que le dije que no");

  // Un toque en el fondo, empezado y terminado afuera, sigue cerrando
  await page.mouse.click(sheet.x + sheet.width + 40, sheet.y + 20);
  await expect(dialog).toHaveCount(0);
});
