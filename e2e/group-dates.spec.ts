import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

test("el chat de grupo separa los mensajes por día, como el privado", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await signIn(page, await createAccount(baseURL!, "Fechas"));
  const now = new Date();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 22, 0);
  const days = [yesterday, new Date(yesterday.getTime() + 60_000), new Date(now.getTime() - 60_000)];
  await page.route("**/api/groups/general/messages*", async (route) => {
    const messages = days.map((at, i) => ({
      id: String(i), body: `Mensaje ${i}`, author: { id: "autor", name: "Autor" }, scheduledAt: at.toISOString(),
    }));
    await route.fulfill({ json: { messages, queued: [], hasMore: false } });
  });
  await page.goto("/grupos/general");
  await expect(page.getByText("Mensaje 2", { exact: true })).toBeVisible();
  const separators = page.locator(".chat__list .chat__date");
  await expect(separators).toHaveText([new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long", year: "numeric" }).format(yesterday), "Hoy"]);
  // El primero del día nuevo vuelve a mostrar quién lo mandó, aunque sea la misma persona
  await expect(page.locator("#gm-1")).toHaveClass(/gmsg--grouped/);
  await expect(page.locator("#gm-2")).not.toHaveClass(/gmsg--grouped/);
});
