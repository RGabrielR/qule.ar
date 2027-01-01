import { expect, test } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 }, serviceWorkers: "block" });

for (const theme of ["oscuro", "penumbra"]) {
  test(`en una foto de grupo, Ver foto es el botón y Reportar queda más chico (${theme})`, async ({ page, baseURL }, info) => {
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    await signIn(page, await createAccount(baseURL!, "Ana Reporta"));
    const created = await page.request.post("/api/groups", { data: { name: uniqueName("Fotos del grupo") }, headers: { Origin: baseURL! } });
    const { id } = await created.json();
    // Las fotos se habilitan por grupo: acá se arman con respuestas de mentira
    await page.route((url) => url.pathname === `/api/groups/${id}`, async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      (body.group ?? body).photoPilot = true;
      await route.fulfill({ response, json: body });
    });
    await page.route((url) => url.pathname === `/api/groups/${id}/messages`, async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      await route.fulfill({ response, json: { ...body, messages: [{
        id: "foto-1", groupId: id, body: "", status: "published", scheduledAt: new Date().toISOString(), photo: "available",
        author: { id: "beto", name: "Beto", photo: null, explicit: false }, replyTo: null, reactions: [],
      }] } });
    });
    await page.goto(`/grupos/${id}`);
    const view = page.getByRole("button", { name: "Ver foto", exact: true });
    const report = page.getByRole("button", { name: "Reportar foto" });
    await expect(view).toBeVisible();
    await expect(report).toHaveText("Reportar");
    // Más liviano que el botón, pero con lugar para el dedo
    await expect(report).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(report).toHaveCSS("border-top-width", "0px");
    const [a, b] = [(await view.boundingBox())!, (await report.boundingBox())!];
    expect(b.height).toBeGreaterThanOrEqual(44);
    // En la misma línea
    expect(Math.abs(a.y + a.height / 2 - (b.y + b.height / 2))).toBeLessThan(1);
    await page.screenshot({ path: info.outputPath(`foto-de-grupo-${theme}.png`), animations: "disabled" });
    await report.click();
    await expect(page.getByRole("dialog")).toBeVisible();
  });
}
