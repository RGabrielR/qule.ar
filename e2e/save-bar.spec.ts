import { expect, request, test } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 } });

for (const theme of ["oscuro", "penumbra"]) {
  test(`Editar perfil: con cambios, Guardar queda a la vista sin bajar hasta el final (${theme})`, async ({ page, baseURL }, info) => {
    const account = await createAccount(baseURL!, "Guarda Rápido");
    await page.addInitScript((t) => {
      localStorage.setItem("mortero:tema", t);
      localStorage.setItem("mortero:avisos-oculto", String(Date.now()));
    }, theme);
    await signIn(page, account);
    await page.goto("/yo/editar");
    const save = page.getByRole("button", { name: "Guardar cambios", exact: true });
    const body = page.getByRole("combobox", { name: "Contextura", exact: true });
    await body.scrollIntoViewIfNeeded();
    await expect(save).not.toBeInViewport();

    await body.selectOption("Atlético");
    await expect(save).toBeInViewport({ ratio: 1 });
    // Apoyada sobre las pestañas: que no se vea pasar el formulario por debajo
    const bar = (await page.locator(".savebar--pinned").boundingBox())!;
    const tabs = (await page.locator(".tabbar").boundingBox())!;
    expect(Math.abs(bar.y + bar.height - tabs.y)).toBeLessThan(2);
    await page.screenshot({ path: info.outputPath(`guardar-${theme}.png`) });
    // Sin cambios de nuevo, deja de estar fija
    await body.selectOption("");
    await expect(save).not.toBeInViewport();

    await body.selectOption("Atlético");
    await save.click();
    await expect(page).toHaveURL(/\/yo$/);
    await expect(page.getByText("Atlético", { exact: true })).toBeVisible();
  });
}

test("Editar perfil: si no se puede guardar, el error se ve aunque no se haya bajado", async ({ page, baseURL }) => {
  const account = await createAccount(baseURL!, "Guarda Error");
  await page.addInitScript(() => localStorage.setItem("mortero:avisos-oculto", String(Date.now())));
  await signIn(page, account);
  await page.goto("/yo/editar");
  await page.route("**/api/me/profile", (route) => route.fulfill({ status: 400, json: { error: "Ese nombre no se puede usar" } }));
  await page.getByRole("group", { name: "Tribus" }).getByRole("button", { name: "Oso", exact: true }).click();
  await page.getByRole("button", { name: "Guardar cambios", exact: true }).click();
  await expect(page.locator(".savebar").getByRole("alert")).toBeInViewport({ ratio: 1 });
});

test("Editar grupo: Guardar queda a la vista con cambios y se suelta al guardar", async ({ page, baseURL }) => {
  const owner = await createAccount(baseURL!, "Dueña Guarda");
  const api = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  let id: string;
  try {
    await expect(await api.post("/api/auth/sign-in/email", { data: { email: owner.email, password: owner.password } })).toBeOK();
    id = (await (await api.post("/api/groups", { data: { name: uniqueName("Grupo guardar") } })).json()).id;
  } finally {
    await api.dispose();
  }
  await page.addInitScript(() => localStorage.setItem("mortero:avisos-oculto", String(Date.now())));
  await page.setViewportSize({ width: 375, height: 560 });
  await signIn(page, owner);
  await page.goto(`/grupos/${id}/editar`);
  await page.getByLabel("Descripción").fill("Una descripción nueva");
  const save = page.getByRole("button", { name: "Guardar cambios", exact: true });
  await expect(save).toBeInViewport({ ratio: 1 });
  await save.click();
  await expect(page.getByRole("button", { name: "Guardado", exact: true })).toBeAttached();
  await expect(page.locator(".savebar--pinned")).toHaveCount(0);
});
