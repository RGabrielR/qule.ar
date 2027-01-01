import { devices, expect, test } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

// En iPhone sin instalar es donde se juntaban todos
test.use({ userAgent: devices["iPhone 15"].userAgent, viewport: { width: 375, height: 812 } });

test("los carteles aparecen de a uno, y el de los avisos solo en las listas", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Un Cartel"));
  const headers = { Origin: baseURL! };
  await expect(await page.request.put("/api/me/privacy", { data: { hideExplicit: false }, headers })).toBeOK();
  const group = (await (await page.request.post("/api/groups", { data: { name: uniqueName("Carteles") }, headers })).json()).id;
  const explicit = page.getByRole("region", { name: "Tapar fotos explícitas" });
  const install = page.locator(".install");
  const notify = page.getByRole("region", { name: "Activar avisos" });

  await page.goto("/cerca");
  await expect(explicit).toBeVisible();
  await expect(install).toHaveCount(0);
  await expect(notify).toHaveCount(0);

  // En las otras listas no compite con nadie
  await page.getByRole("link", { name: "Mensajes", exact: true }).click();
  await expect(notify).toBeVisible();
  for (const path of [`/grupos/${group}/info`, `/grupos/${group}/editar`, `/grupos/${group}/invitaciones`]) {
    await page.goto(path);
    await expect(page.getByRole("button", { name: "Volver", exact: true })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(notify).toHaveCount(0);
  }

  await page.goto("/cerca");
  await explicit.getByRole("button", { name: "Ahora no" }).click();
  await expect(install).toBeVisible();
  await expect(notify).toHaveCount(0);
  await install.getByRole("button", { name: "Ahora no" }).click();
  await expect(install).toHaveCount(0);
  await expect(notify).toBeVisible();
});
