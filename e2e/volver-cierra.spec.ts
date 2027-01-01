import { expect, test, type Page } from "@playwright/test";
import { createAccount, openProfile, signIn, uniqueName } from "./fixtures";

/** Responde las preguntas de la app (confirm) y cuenta cuántas hubo. */
function answers(page: Page) {
  const state = { accept: false, asked: [] as string[] };
  page.on("dialog", async (dialog) => {
    state.asked.push(dialog.message());
    await (state.accept ? dialog.accept() : dialog.dismiss());
  });
  return state;
}

async function newGroup(page: Page, baseURL: string) {
  const created = await page.request.post("/api/groups", { data: { name: uniqueName("Volver") }, headers: { Origin: baseURL } });
  await expect(created).toBeOK();
  return (await created.json()).id as string;
}

test("volver con una ventana abierta la cierra y te deja en la misma pantalla", async ({ page, baseURL }) => {
  const other = await createAccount(baseURL!, "Otra Persona");
  await signIn(page, await createAccount(baseURL!, "Quien Vuelve"));
  await openProfile(page, other);
  const profile = page.url();

  for (const name of ["Reportar", "Bloquear"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(profile);
  }

  // Cerrada con su botón no queda un paso de más: volver sale del perfil a la primera
  await page.getByRole("button", { name: "Bloquear", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancelar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => history.state?.step ?? null)).toBeNull();
  await page.goBack();
  await expect(page).toHaveURL(/\/cerca$/);
});

test("bloquear desde la ventana sale del perfil", async ({ page, baseURL }) => {
  const other = await createAccount(baseURL!, "Para Bloquear");
  await signIn(page, await createAccount(baseURL!, "Quien Bloquea"));
  await openProfile(page, other);
  await page.getByRole("button", { name: "Bloquear", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Bloquear" }).click();
  await expect(page).toHaveURL(/\/cerca$/);
});

test("volver mientras creás un grupo cierra la ventana, y crearlo no deja pasos de más", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Quien Crea"));
  await page.getByRole("link", { name: "Mensajes", exact: true }).click();
  await page.getByRole("link", { name: "Grupos", exact: true }).click();
  await page.getByRole("button", { name: /Crear/ }).click();
  await page.getByRole("dialog").getByLabel("Nombre").fill("A medio escribir");
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/grupos$/);

  await page.getByRole("button", { name: /Crear/ }).click();
  await page.getByRole("dialog").getByLabel("Nombre").fill(uniqueName("Creado"));
  await page.getByRole("dialog").getByRole("button", { name: "Crear grupo" }).click();
  await expect(page).toHaveURL(/\/grupos\/[^/]+$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/grupos$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/\/mensajes$/);
});

test("Editar perfil pregunta antes de perder lo escrito: al cambiar de pestaña y al volver", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Quien Edita"));
  await page.getByRole("link", { name: "Yo", exact: true }).click();
  await page.getByRole("link", { name: "Editar perfil", exact: true }).click();
  await expect(page).toHaveURL(/\/yo\/editar$/);
  const dialog = answers(page);

  // Sin cambios no pregunta nada
  await page.getByRole("link", { name: "Grupos", exact: true }).click();
  await expect(page).toHaveURL(/\/grupos$/);
  expect(dialog.asked).toHaveLength(0);
  await page.goBack();

  const about = page.getByLabel("Sobre mí");
  await about.fill("Me gusta andar en bici");
  await page.getByRole("link", { name: "Gente", exact: true }).click();
  expect(dialog.asked).toHaveLength(1);
  await expect(page).toHaveURL(/\/yo\/editar$/);
  await expect(about).toHaveValue("Me gusta andar en bici");

  // Dos veces: si te quedás, la próxima vuelta pregunta de nuevo
  for (const times of [2, 3]) {
    await page.goBack();
    await expect.poll(() => dialog.asked.length).toBe(times);
    await expect(page).toHaveURL(/\/yo\/editar$/);
    await expect(about).toHaveValue("Me gusta andar en bici");
  }

  dialog.accept = true;
  await page.goBack();
  await expect(page).toHaveURL(/\/yo$/);
  expect(dialog.asked).toHaveLength(4);
});

test("guardar el perfil no pregunta, y volver no te lleva de nuevo a editar", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Quien Guarda"));
  const dialog = answers(page);
  await page.getByRole("link", { name: "Grupos", exact: true }).click();
  await page.getByRole("link", { name: "Yo", exact: true }).click();
  await page.getByRole("link", { name: "Editar perfil", exact: true }).click();
  await page.getByLabel("Sobre mí").fill("Guardado");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page).toHaveURL(/\/yo$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/yo$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/grupos$/);
  expect(dialog.asked).toHaveLength(0);
});

test("Editar grupo pregunta antes de perder lo escrito, y guardado ya no", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Quien Administra"));
  const id = await newGroup(page, baseURL!);
  await page.goto(`/grupos/${id}/info`);
  await page.getByRole("button", { name: /^Opciones del grupo/ }).click();
  await page.getByRole("link", { name: "Editar grupo" }).click();
  await expect(page).toHaveURL(/\/editar$/);
  const dialog = answers(page);

  const description = page.getByLabel("Descripción");
  await description.fill("Salidas de los jueves");
  await page.getByRole("link", { name: "Mensajes", exact: true }).click();
  await page.getByRole("button", { name: "Volver", exact: true }).click();
  expect(dialog.asked).toEqual(Array(2).fill("¿Descartar los cambios del grupo?"));
  await expect(page).toHaveURL(/\/editar$/);

  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByRole("button", { name: "Guardado" })).toBeVisible();
  await page.getByRole("button", { name: "Volver", exact: true }).click();
  await expect(page).toHaveURL(/\/info$/);
  expect(dialog.asked).toHaveLength(2);
});

test("cerrar una ventana y volver enseguida, mientras baja, sale de la pantalla", async ({ page, baseURL }) => {
  const other = await createAccount(baseURL!, "Apuro");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await signIn(page, await createAccount(baseURL!, "Quien Apura"));
  await openProfile(page, other);
  await page.getByRole("button", { name: "Reportar", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.evaluate(() => {
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button, dialog button')];
    buttons.find((button) => button.textContent === "Cancelar")!.click();
    document.querySelector<HTMLButtonElement>('button[aria-label="Volver"]')!.click();
  });
  await expect(page).toHaveURL(/\/cerca$/);
});
