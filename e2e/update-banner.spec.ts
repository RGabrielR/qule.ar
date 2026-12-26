import { expect, test, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

const banner = (page: Page) => page.getByText("Hay una versión nueva");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

/** La página que se abre es siempre la de este build: como un celular que sigue abriendo la que tenía guardada. */
async function publish(page: Page, version: string) {
  await page.unroute("**/version.json");
  await page.route("**/version.json", (route) => route.fulfill({ json: { version } }));
}
async function open(page: Page) {
  const checked = page.waitForResponse("**/version.json");
  await page.goto("/entrar");
  await checked;
  await expect(button(page, "Entrar")).toBeVisible();
}

test("\"Después\" se respeta al volver a abrir la app, y la próxima versión avisa de nuevo", async ({ page }) => {
  await publish(page, "nueva-1");
  await open(page);
  await button(page, "Después").click();
  await expect(banner(page)).toBeHidden();
  await open(page);
  await expect(banner(page)).toBeHidden();
  await publish(page, "nueva-2");
  await open(page);
  await expect(banner(page)).toBeVisible();
});

test("\"Actualizar\" pide la página de nuevo, y si no alcanza, no insiste", async ({ page }) => {
  await publish(page, "nueva-1");
  await open(page);
  const fresh = page.waitForRequest((r) => r.isNavigationRequest() && r.url().endsWith("/entrar?actualizar=nueva-1"));
  const checked = page.waitForEvent("load").then(() => page.waitForResponse("**/version.json"));
  await button(page, "Actualizar").click();
  await fresh;
  await checked;
  await expect(page).toHaveURL(/\/entrar$/);
  await expect(button(page, "Entrar")).toBeVisible();
  await expect(banner(page)).toBeHidden();
});

test("al día siguiente vuelve a avisar", async ({ page }) => {
  await publish(page, "nueva-1");
  await open(page);
  await button(page, "Después").click();
  await page.evaluate(() => {
    const key = "mortero:version-nueva";
    const saved = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...saved, at: saved.at - 25 * 3_600_000 }));
  });
  await open(page);
  await expect(banner(page)).toBeVisible();
});
