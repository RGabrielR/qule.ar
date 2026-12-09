import { expect, test } from "@playwright/test";
import path from "node:path";
import { createAccount, signIn } from "./fixtures";

const heic = path.join(__dirname, "fixtures/foto-prueba.heic");

test("una foto HEIC abre el recorte y se guarda en el perfil y el álbum privado", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Perfil HEIC"));
  await page.goto("/yo/editar");
  const inputs = page.locator('input[type="file"]');
  const crop = page.getByRole("dialog", { name: "Recortá la foto" });
  for (const isPrivate of [false, true]) {
    await inputs.nth(isPrivate ? 1 : 0).setInputFiles(heic);
    await expect(crop).toBeVisible();
    const saved = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/api/me/photos"));
    await crop.getByRole("button", { name: isPrivate ? "Subir al álbum" : "Subir foto", exact: true }).click();
    expect((await saved).status()).toBe(200);
    await expect(crop).toBeHidden();
  }
  const me = await page.request.get("/api/me");
  await expect(me).toBeOK();
  const photos = (await me.json()).photos as { isPrivate: boolean }[];
  expect(photos.map((photo) => photo.isPrivate).sort()).toEqual([false, true]);
});

test("el chat privado prepara tanto una HEIC normal como una temporal", async ({ page, request, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Envío HEIC"));
  const target = await createAccount(baseURL!, "Destino HEIC");
  const headers = { Origin: baseURL! };
  await expect(await request.post("/api/auth/sign-in/email", { headers, data: target })).toBeOK();
  const { user } = await (await request.get("/api/me")).json();
  const started = await page.request.post("/api/conversations", { headers, data: { userId: user.id } });
  await expect(started).toBeOK();
  const { id } = await started.json();
  await page.goto(`/mensajes/${id}`);

  for (const expiring of [false, true]) {
    await page.getByRole("button", { name: "Mandar foto" }).click();
    const picker = page.waitForEvent("filechooser");
    await page.getByRole("menuitem", { name: expiring ? /Foto temporal/ : "Foto", exact: !expiring }).click();
    const upload = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/messages"));
    await (await picker).setFiles(heic);
    const response = await upload;
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({ kind: "photo", expiring });
  }
});

test("la foto HEIC se ve antes de crear el grupo y queda guardada", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Dueño HEIC"));
  await page.goto("/grupos");
  await page.getByRole("button", { name: "Crear", exact: true }).click();
  const create = page.getByRole("dialog", { name: "Crear un grupo" });
  await create.getByRole("textbox", { name: "Nombre" }).fill("Grupo de prueba HEIC");
  const saved = page.waitForResponse((response) =>
    response.request().method() === "POST" && /\/api\/groups\/[^/]+\/photo$/.test(response.url()),
  );
  await create.locator('input[type="file"]').setInputFiles(heic);
  const preview = create.locator("img");
  await expect(preview).toBeVisible();
  await expect.poll(() => preview.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await create.getByRole("button", { name: "Crear grupo", exact: true }).click();
  expect((await saved).status()).toBe(200);
  await expect(page).toHaveURL(/\/grupos\/[^/?]+$/);
  const group = new URL(page.url()).pathname.replace("/grupos/", "/api/groups/");
  const info = await page.request.get(group);
  await expect(info).toBeOK();
  expect((await info.json()).photo).toMatch(/^\/api\/files\//);
});
