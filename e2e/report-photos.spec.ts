import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { createAccount, signIn } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 } });

test("Moderación: las fotos reportadas arrancan pixeladas y cada toque las muestra más nítidas", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Modera Fotos"));
  await page.route((url) => url.pathname === "/api/me", async (route) => {
    const me = await (await route.fetch()).json();
    await route.fulfill({ json: { ...me, user: { ...me.user, isAdmin: true, access: ["reports"] } } });
  });
  await page.route((url) => url.pathname === "/api/admin/stats", (route) =>
    route.fulfill({ json: { users: 10, groups: 2, openReports: 1, suspended: 0, openAppeals: 0 } }));
  await page.route((url) => url.pathname === "/api/admin/report-spam", (route) => route.fulfill({ json: { alerts: [], muted: [] } }));
  const now = new Date().toISOString();
  await page.route((url) => url.pathname === "/api/admin/reports", (route) => route.fulfill({
    json: [{
      id: "rep1", subject: "foto:m1", subjectReporters: 1, reporterMuted: false, reason: "fotos inapropiadas", details: null,
      status: "open", urgent: false, automatic: false, targetAutoHidden: false, targetAutoSuspendAt: null, resolution: null,
      createdAt: now, messageId: "m1", messageKind: "group", message: { body: null, photo: true, deleted: false, hidden: true },
      reporter: null, reporterHidden: true, target: { id: "u1", name: "Autor", age: 30, photo: null }, group: null,
      evidenceFiles: 1, photoVerification: false, photoEvidence: false, targetSuspendedAt: null, targetReportCount: 1, photos: 1,
    }],
  }));
  // El servidor manda cada nivel; acá alcanza con un color por nivel
  const colors = ["#552222", "#884433", "#bb7755", "#eeccaa"];
  const levels: number[] = [];
  await page.route((url) => url.pathname.startsWith("/api/admin/reports/rep1/photos/"), async (route) => {
    const level = Number(new URL(route.request().url()).searchParams.get("nivel"));
    levels.push(level);
    const body = await sharp({ create: { width: 480, height: 480, channels: 3, background: colors[level] } }).webp().toBuffer();
    await route.fulfill({ body, contentType: "image/webp" });
  });

  await page.goto("/admin");
  const photo = page.getByRole("button", { name: /^Foto 1, muy pixelada/ });
  await expect(photo).toBeEnabled();
  await photo.click();
  await expect(page.getByRole("button", { name: /^Foto 1, pixelada/ })).toBeEnabled();
  await page.getByRole("button", { name: /^Foto 1, pixelada/ }).click();
  await page.getByRole("button", { name: /^Foto 1, casi nítida/ }).click();
  await expect(page.getByRole("button", { name: "Foto 1, nítida" })).toBeDisabled();
  expect(levels).toEqual([0, 1, 2, 3]);
  await page.getByRole("button", { name: "Foto 1, nítida" }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/fotos-reportadas.png" });
});
