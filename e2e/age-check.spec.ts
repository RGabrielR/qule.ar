import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { createAccount, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 }, serviceWorkers: "block" });

const photo = () => sharp({ create: { width: 600, height: 380, channels: 3, background: { r: 136, g: 153, b: 170 } } }).png().toBuffer();
const noOverflow = async (page: import("@playwright/test").Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

for (const theme of ["oscuro", "penumbra"] as const) {
  test(`una cuenta suspendida por parecer menor puede mandar un documento (${theme})`, async ({ page, baseURL }) => {
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    await signIn(page, await createAccount(baseURL!, "Luz"));
    await page.route("**/api/me", async (route) => {
      const me = await (await route.fetch()).json();
      await route.fulfill({ json: { ...me, profile: { ...me.profile, suspendedAt: new Date().toISOString(), suspendedUntil: null, suspendReason: "Hay señales de que tenés menos de 18 años." } } });
    });
    await page.route("**/api/appeal", (route) => route.fulfill({ json: null }));
    let check: object = { status: "available", attemptsLeft: 3, response: null, submittedAt: null };
    let sent = "";
    await page.route("**/api/appeal/age", (route) => {
      const method = route.request().method();
      if (method === "POST") {
        sent = route.request().headers()["content-type"];
        check = { status: "pending", attemptsLeft: 2, response: null, submittedAt: new Date().toISOString() };
      }
      if (method === "DELETE") check = { status: "available", attemptsLeft: 2, response: null, submittedAt: null };
      return route.fulfill({ json: check });
    });
    await page.goto("/");
    const card = page.getByRole("region", { name: "Verificar tu edad" });
    await expect(card.getByText("Es opcional.")).toBeVisible();
    await expect(card.getByRole("button", { name: "Mandar foto" })).toBeDisabled();
    // Un archivo que no es una foto se nota antes de mandarlo
    await card.getByLabel(/Foto del documento/).setInputFiles({ name: "roto.png", mimeType: "image/png", buffer: Buffer.from("no es una foto") });
    await expect(card.getByRole("alert")).toHaveText(/No pudimos leer esa foto/);
    await expect(card.getByRole("button", { name: "Mandar foto" })).toBeDisabled();
    await card.getByLabel(/Foto del documento/).setInputFiles({ name: "dni.png", mimeType: "image/png", buffer: await photo() });
    const preview = card.getByRole("img", { name: "La foto que vas a mandar" });
    await expect.poll(() => preview.evaluate((c: HTMLCanvasElement) => c.getContext("2d")!.getImageData(5, 5, 1, 1).data[3])).toBe(255);
    await noOverflow(page);
    await card.getByRole("button", { name: "Mandar foto" }).click();
    await expect(card.getByText(/Recibimos tu foto/)).toBeVisible();
    expect(sent).toMatch(/^multipart\/form-data/);
    // Pedir una revisión sin documento sigue estando
    await expect(page.getByRole("button", { name: "Pedir revisión" })).toBeVisible();
    await card.getByRole("button", { name: "Borrar la foto" }).click();
    await expect(card.getByText("Te quedan 2 intentos.")).toBeVisible();
  });

  test(`Moderación revisa el documento y decide (${theme})`, async ({ page, baseURL }) => {
    await page.addInitScript((value) => {
      localStorage.setItem("mortero:tema", value);
      localStorage.setItem("mortero:avisos-oculto", String(Date.now()));
    }, theme);
    await signIn(page, await createAccount(baseURL!, "Verifica"));
    await page.route("**/api/me", async (route) => {
      const me = await (await route.fetch()).json();
      await route.fulfill({ json: { ...me, user: { ...me.user, isAdmin: true, access: ["ageVerification"] } } });
    });
    await page.route("**/api/admin/stats", (route) => route.fulfill({
      json: { users: 2, groups: 0, openReports: 0, suspended: 1, openAppeals: 0, openAgeDocuments: 1 },
    }));
    let decided: unknown;
    const item = {
      id: "d1", person: { id: "luz", name: "Luz", age: 22, photo: null }, submittedAt: new Date().toISOString(), suspendedAt: new Date().toISOString(),
      suspendReason: "Parece menor", attempts: 2, suspendedByMe: false, othersCanReview: true,
    };
    await page.route("**/api/admin/age", (route) => route.fulfill({ json: decided ? [] : [item] }));
    let opened = false;
    await page.route("**/api/admin/age/accesses", (route) => route.fulfill({ json: opened
      ? [{ id: "a1", at: "2026-12-24T12:00:00.000Z", by: "Verifica", person: "Luz", reason: "Para revisar la verificación" }] : [] }));
    await page.route("**/api/admin/age/d1/photo", async (route) => {
      opened = true;
      return route.fulfill({ contentType: "image/png", body: await photo() });
    });
    await page.route("**/api/admin/age/d1/decide", (route) => {
      decided = route.request().postDataJSON();
      return route.fulfill({ json: { ok: true } });
    });
    await page.goto("/admin");
    const list = page.getByRole("region", { name: "Verificar edad" });
    await expect(list.getByText("intento 2")).toBeVisible();
    const accesses = page.getByRole("region", { name: "Últimos accesos" });
    await expect(accesses.getByText("Nadie abrió un documento todavía.")).toBeVisible();
    // Sin abrir la foto no se puede decidir
    await expect(list.getByRole("button", { name: "Aprobar" })).toHaveCount(0);
    await list.getByRole("button", { name: "Ver documento" }).click();
    await expect(list.getByAltText("Documento para verificar la edad")).toBeVisible();
    await expect(accesses.getByRole("listitem")).toHaveText(/Verifica abrió el de Luz.*Para revisar la verificación/);
    await list.getByRole("button", { name: "Rechazar" }).click();
    await expect(list.getByRole("textbox", { name: /Respuesta/ })).toHaveValue(/fecha de nacimiento/);
    await list.getByRole("button", { name: "Cancelar" }).click();
    await list.getByRole("button", { name: "Aprobar" }).click();
    await list.getByRole("checkbox", { name: /Reactivar la cuenta/ }).uncheck();
    await noOverflow(page);
    await page.screenshot({ path: test.info().outputPath(`revisar-${theme}.png`), fullPage: true });
    await list.getByRole("button", { name: "Aprobar sin reactivar" }).click();
    await expect(list.getByText("No hay verificaciones pendientes.")).toBeVisible();
    expect(decided).toEqual({ decision: "approve", lift: false });
  });

  test(`La administración general ve y borra un documento ya revisado (${theme})`, async ({ page, baseURL }) => {
    await page.addInitScript((value) => {
      localStorage.setItem("mortero:tema", value);
      localStorage.setItem("mortero:avisos-oculto", String(Date.now()));
    }, theme);
    await signIn(page, await createAccount(baseURL!, "Admin"));
    await page.route("**/api/me", async (route) => {
      const me = await (await route.fetch()).json();
      await route.fulfill({ json: { ...me, user: { ...me.user, isAdmin: true, access: ["owner"] } } });
    });
    await page.route("**/api/admin/stats", (route) => route.fulfill({
      json: { users: 2, groups: 0, openReports: 0, suspended: 0, openAppeals: 0, openAgeDocuments: 0 },
    }));
    await page.route((url) => url.pathname === "/api/admin/reports", (route) => route.fulfill({ json: [] }));
    await page.route("**/api/admin/report-spam", (route) => route.fulfill({ json: { alerts: [], muted: [] } }));
    let deleted = false;
    await page.route("**/api/admin/people", (route) => route.fulfill({ json: { more: false, people: [{
      id: "luz", name: "Luz", photo: null, joinedAt: "2026-10-01T12:00:00.000Z", owner: false, permissions: [], suspendedAt: null, suspendedUntil: null,
      suspendReason: null, hidden: false, openReports: 0, ageDocuments: deleted ? [] : [{ id: "d1", approved: true, reviewedAt: "2026-12-23T12:00:00.000Z" }],
    }] } }));
    let why = "";
    await page.route("**/api/admin/age/accesses?userId=luz", (route) => route.fulfill({ json: [
      ...(why ? [{ id: "a2", at: "2026-12-24T13:00:00.000Z", by: "Admin", person: "Luz", reason: why }] : []),
      { id: "a1", at: "2026-12-23T12:00:00.000Z", by: "Verifica", person: "Luz", reason: "Para revisar la verificación" },
    ] }));
    await page.route("**/api/admin/age/kept/d1/photo", async (route) => {
      why = route.request().postDataJSON().reason;
      return route.fulfill({ contentType: "image/png", body: await photo() });
    });
    await page.route("**/api/admin/age/kept/d1", (route) => {
      deleted = route.request().method() === "DELETE";
      return route.fulfill({ json: { ok: true } });
    });
    await page.goto("/admin");
    await page.getByRole("tab", { name: "Personas" }).click();
    await page.getByRole("button", { name: "Documento de edad" }).click();
    const dialog = page.getByRole("dialog", { name: "Documento de Luz" });
    await expect(dialog.getByText("Edad verificada")).toBeVisible();
    // Pide para qué, y queda anotado al lado
    await expect(dialog.getByRole("listitem")).toHaveCount(1);
    await expect(dialog.getByRole("button", { name: "Ver documento" })).toBeDisabled();
    await dialog.getByRole("textbox", { name: "Para qué la abrís" }).fill("Pidió que la revisemos de nuevo");
    await dialog.getByRole("button", { name: "Ver documento" }).click();
    await expect(dialog.getByRole("listitem").first()).toHaveText(/Admin.*Pidió que la revisemos de nuevo/);
    await expect(dialog.getByAltText("Documento para verificar la edad")).toBeVisible();
    await noOverflow(page);
    await page.screenshot({ path: test.info().outputPath(`guardado-${theme}.png`) });
    await dialog.getByRole("button", { name: "Borrar la foto" }).click();
    await dialog.getByRole("button", { name: "Borrar", exact: true }).click();
    await dialog.getByRole("button", { name: "Listo" }).click();
    await expect(page.getByRole("button", { name: "Documento de edad" })).toHaveCount(0);
  });
}
