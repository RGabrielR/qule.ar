import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 }, serviceWorkers: "block" });

for (const theme of ["oscuro", "penumbra"] as const) {
  test(`Moderación puede elegir el plazo de una suspensión (${theme})`, async ({ page, baseURL }) => {
    const moderator = await createAccount(baseURL!, "Modera");
    await page.addInitScript((value) => {
      localStorage.setItem("mortero:tema", value);
      localStorage.setItem("mortero:avisos-oculto", String(Date.now()));
    }, theme);
    await signIn(page, moderator);
    await page.route("**/api/me", async (route) => {
      const me = await (await route.fetch()).json();
      await route.fulfill({ json: { ...me, user: { ...me.user, isAdmin: true, access: ["sanctions"] } } });
    });
    await page.route("**/api/admin/stats", (route) => route.fulfill({
      json: { users: 2, groups: 0, openReports: 0, suspended: 0, openAppeals: 0 },
    }));
    await page.route((url) => url.pathname === "/api/admin/reports", (route) => route.fulfill({ json: [] }));
    await page.route("**/api/admin/report-spam", (route) => route.fulfill({ json: { alerts: [], muted: [] } }));
    const targetId = "cuenta-de-prueba";
    // Una sola lectura del reloj, como en el servidor: con dos, 1 ms de diferencia da «2 horas y 1 minuto»
    let appliedAt: number | null = null;
    await page.route("**/api/admin/accounts/search", (route) => route.fulfill({
      json: { ambiguous: false, account: { id: targetId, name: "Luz", suspendedAt: null } },
    }));
    await page.route(`**/api/admin/users/${targetId}/suspend`, (route) => {
      expect(route.request().postDataJSON()).toEqual({
        reason: "Incumplió las reglas del grupo", duration: { unit: "hours", amount: 2 },
      });
      appliedAt = Date.now();
      return route.fulfill({ json: { ok: true } });
    });
    await page.route("**/api/admin/suspended", (route) => route.fulfill({ json: appliedAt ? [{
      id: targetId, name: "Luz", photo: null, suspendedAt: new Date(appliedAt).toISOString(),
      suspendedUntil: new Date(appliedAt + 7_200_000).toISOString(), preventive: false, automatic: false,
    }] : [] }));

    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Moderación" })).toBeVisible();
    expect(await page.locator("html").getAttribute("data-theme")).toBe(theme === "penumbra" ? theme : null);
    await page.getByRole("tab", { name: "Suspendidas" }).click();
    await page.getByRole("textbox", { name: "ID de la cuenta o código de la captura" }).fill(targetId);
    await page.getByRole("button", { name: "Buscar cuenta" }).click();
    await page.getByRole("button", { name: "Suspender cuenta" }).click();

    const dialog = page.getByRole("dialog", { name: "Suspender a Luz" });
    const submit = dialog.getByRole("button", { name: "Suspender", exact: true });
    const duration = dialog.getByRole("combobox", { name: "Duración" });
    await expect(duration.getByRole("option")).toHaveText(["Elegí la duración", "Horas", "Días", "Meses", "Permanente"]);
    await dialog.getByRole("textbox", { name: "Motivo (la persona lo va a ver)" }).fill("Incumplió las reglas del grupo");
    // Una plantilla reemplaza el motivo, y se puede editar
    const reason = dialog.getByRole("textbox", { name: "Motivo (la persona lo va a ver)" });
    await dialog.getByRole("combobox", { name: /^Plantilla/ }).selectOption("Insultos o maltrato");
    await expect(reason).toHaveValue(/Insultaste o maltrataste/);
    await reason.fill("Incumplió las reglas del grupo");
    await expect(submit).toBeDisabled();
    await duration.selectOption("permanent");
    await expect(dialog.getByText(/lo borrado no vuelve/)).toBeVisible();
    await expect(submit).toBeEnabled();
    await duration.selectOption("hours");
    await dialog.getByRole("spinbutton", { name: "Cantidad de horas" }).fill("2");
    await submit.click();

    await expect(dialog).toBeHidden();
    await expect(page.getByText(/Duración: 2 horas · Puede volver en/)).toBeVisible();
  });
}

test("la cuenta suspendida ve las horas totales y el tiempo restante se actualiza", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Suspendida de prueba"));
  const now = Date.now();
  const start = new Date(now - 3_600_000).toISOString();
  const end = new Date(now + 3_600_000).toISOString();
  await page.clock.install({ time: new Date(now) });
  await page.route("**/api/me", async (route) => {
    const me = await (await route.fetch()).json();
    await route.fulfill({ json: { ...me, profile: { ...me.profile, suspendedAt: start, suspendedUntil: end } } });
  });
  await page.route("**/api/appeal", (route) => route.fulfill({ json: null }));
  await page.goto("/cerca");
  const timing = page.getByText(/Duración: 2 horas · Podés volver en/);
  await expect(timing).toContainText("1 hora");
  await page.clock.fastForward(120_000);
  await expect(timing).toContainText("58 minutos");
});

test("con el permiso Reportes se ofrecen solo plazos cortos", async ({ page, baseURL }) => {
  await page.addInitScript(() => localStorage.setItem("mortero:avisos-oculto", String(Date.now())));
  await signIn(page, await createAccount(baseURL!, "Modera poco"));
  await page.route("**/api/me", async (route) => {
    const me = await (await route.fetch()).json();
    await route.fulfill({ json: { ...me, user: { ...me.user, isAdmin: true, access: ["reports"] } } });
  });
  await page.route("**/api/admin/stats", (route) => route.fulfill({
    json: { users: 2, groups: 0, openReports: 1, suspended: 0, openAppeals: 0 },
  }));
  const report = {
    id: "r1", subject: "u:luz", subjectReporters: 1, reporterMuted: false, reason: "acoso", details: "Insiste después de un no",
    profileText: null, status: "open", urgent: false, automatic: false, targetAutoHidden: false, targetAutoSuspendAt: null,
    resolution: null, createdAt: new Date().toISOString(), messageId: null, messageKind: null, message: null, reporter: null,
    reporterHidden: true, target: { id: "luz", name: "Luz", age: 30, photo: null }, group: null, evidenceFiles: 0,
    photoVerification: false, photoEvidence: false, photos: 0, targetSuspendedAt: null, targetReportCount: 1,
  };
  let sent: unknown;
  await page.route((url) => url.pathname === "/api/admin/reports", (route) => route.fulfill({ json: sent ? [] : [report] }));
  await page.route("**/api/admin/users/luz/suspend", (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill({ json: { ok: true } });
  });

  await page.goto("/admin");
  await page.getByRole("button", { name: "Suspender hasta 3 días" }).click();
  const dialog = page.getByRole("dialog", { name: "Suspender a Luz" });
  const submit = dialog.getByRole("button", { name: "Suspender", exact: true });
  await expect(dialog.getByRole("combobox", { name: "Duración" }).getByRole("option")).toHaveText(["Elegí la duración", "Horas", "Días"]);
  // Primero las plantillas del motivo reportado; las de menores no van con un plazo corto
  const template = dialog.getByRole("combobox", { name: /^Plantilla/ });
  await expect(template.locator("optgroup").first().locator("option")).toHaveText([
    "Insultos o maltrato", "Insistir después de un no", "Discriminación", "Datos personales de otra persona",
  ]);
  await expect(template.locator("option", { hasText: "menor" })).toHaveCount(0);
  // Las graves tampoco: las decide alguien con Suspensiones
  for (const label of ["Amenazas", "Contenido íntimo de otra persona", "Imágenes falsas de una persona real"]) {
    await expect(template.getByRole("option", { name: label, exact: true })).toHaveCount(0);
  }
  await template.selectOption("Insistir después de un no");
  await dialog.getByRole("combobox", { name: "Duración" }).selectOption("days");
  await dialog.getByRole("spinbutton", { name: "Cantidad de días" }).fill("4");
  await expect(submit).toBeDisabled();
  await dialog.getByRole("spinbutton", { name: "Cantidad de días" }).fill("3");
  await submit.click();
  await expect(dialog).toBeHidden();
  expect(sent).toMatchObject({ duration: { unit: "days", amount: 3 }, reason: expect.stringMatching(/Un no alcanza/) });
});
