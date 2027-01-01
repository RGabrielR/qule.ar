import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

test("Se puede mandar una sugerencia desde Yo, y sin permiso no se lee el buzón", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Sole Sugerencias"));
  await page.getByRole("link", { name: "Yo", exact: true }).click();
  await page.getByRole("link", { name: "Sugerencias y errores" }).click();

  const send = page.getByRole("button", { name: "Mandar", exact: true });
  await page.getByRole("button", { name: "Una idea nueva" }).click();
  await page.getByLabel("Contanos").fill("corto");
  await expect(send).toBeDisabled();
  await page.getByLabel("Contanos").fill("Estaría bueno tener un modo claro");
  await expect(page.getByText("La lee el equipo, que puede ayudarse con una IA.")).toBeVisible();
  const sent = page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname === "/api/suggestions");
  await send.click();
  expect((await sent).postDataJSON()).toMatchObject({ aiNotice: true });
  await expect(page.getByText("¡Gracias!")).toBeVisible();

  expect((await page.request.get("/api/admin/suggestions")).status()).toBe(403);
});

test("Moderación lee todo el buzón, pero sin el permiso Sugerencias no publica ni descarta", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  // Sin el aviso de notificaciones, que tapa el final de la lista
  await page.addInitScript(() => localStorage.setItem("mortero:avisos-oculto", String(Date.now())));
  await signIn(page, await createAccount(baseURL!, "Mora Moderadora"));
  let access = ["reports"];
  await page.route((url) => url.pathname === "/api/me", async (route) => {
    const me = await (await route.fetch()).json();
    await route.fulfill({ json: { ...me, user: { ...me.user, isAdmin: true, access } } });
  });
  await page.route((url) => url.pathname === "/api/admin/stats", (route) =>
    route.fulfill({ json: { users: 10, groups: 2, openReports: 0, suspended: 0, openAppeals: 0 } }));
  await page.route((url) => url.pathname === "/api/admin/reports", (route) => route.fulfill({ json: [] }));
  await page.route((url) => url.pathname === "/api/admin/suggestions", async (route) => {
    const limit = Number(new URL(route.request().url()).searchParams.get("limit"));
    const all = Array.from({ length: 56 }, (_, i) => ({ id: `s${i}`, kind: "idea", body: `Sugerencia número ${i + 1}`, createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString() }));
    await route.fulfill({ json: { pending: all.slice(0, limit), total: 56, canManage: access.includes("suggestions"), published: [], githubReady: true } });
  });

  await page.goto("/admin");
  await page.getByRole("tab", { name: "Sugerencias" }).click();
  await expect(page.getByText("Sugerencia número 50", { exact: true })).toBeAttached();
  await expect(page.getByText("Sugerencia número 51", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Ver más (6)" }).click();
  await expect(page.getByText("Sugerencia número 56", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Ver más/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Descartar" })).toHaveCount(0);

  access = ["reports", "suggestions"];
  await page.reload();
  await page.getByRole("tab", { name: "Sugerencias" }).click();
  await expect(page.getByRole("button", { name: "Descartar" })).toHaveCount(50);
});
