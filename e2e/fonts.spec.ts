import { expect, test } from "@playwright/test";

test("las letras salen de la app: no se pide nada a otro servidor", async ({ page, baseURL }) => {
  const asked: string[] = [];
  page.on("request", (r) => { if (/^https?:/.test(r.url())) asked.push(r.url()); });
  await page.goto("/entrar");
  await expect(page.getByRole("textbox", { name: "Email" })).toBeVisible();
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replaceAll('"', ""));
  });
  expect(new Set(loaded)).toEqual(new Set(["Inter", "Bricolage Grotesque"]));
  expect(asked.filter((url) => !url.startsWith(baseURL!))).toEqual([]);
  // Las de otros idiomas, solo si hacen falta
  expect(asked.some((url) => url.includes("latin-ext"))).toBe(false);
});
