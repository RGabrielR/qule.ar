import { expect, test, type Page } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

async function newChat(page: Page, baseURL: string, name: string) {
  await signIn(page, await createAccount(baseURL, "Abre Chat"));
  const other = await createAccount(baseURL, name);
  const people = await (await page.request.get("/api/nearby")).json();
  const list = (Array.isArray(people) ? people : people.people ?? people.items) as { id: string; displayName?: string; name?: string }[];
  const userId = list.find((p) => (p.displayName ?? p.name) === other.name)!.id;
  const res = await page.request.post("/api/conversations", { data: { userId }, headers: { Origin: baseURL } });
  await expect(res).toBeOK();
  return { other, id: (await res.json()).id as string };
}

test.describe("en la compu", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("al abrir un chat ya se puede escribir, y uno nuevo dice a quién", async ({ page, baseURL }, info) => {
    const { other, id } = await newChat(page, baseURL!, "Nico Nuevo");
    await page.goto(`/mensajes/${id}`);
    const input = page.getByRole("textbox", { name: "Mensaje", exact: true });
    await expect(input).toBeFocused();
    const empty = page.getByText(`Mandale un mensaje a ${other.name}`);
    await expect(empty).toBeVisible();
    await page.screenshot({ path: info.outputPath("chat-nuevo-compu.png") });
    await page.keyboard.type("Hola");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("log").getByText("Hola", { exact: true })).toBeVisible();
    await expect(empty).toHaveCount(0);

    const group = await (await page.request.post("/api/groups", { headers: { Origin: baseURL! }, data: { name: uniqueName("Para escribir") } })).json();
    await page.goto(`/grupos/${group.id}`);
    await expect(page.locator(".composer__input")).toBeFocused();
  });
});

test.describe("en el celular", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  for (const theme of ["oscuro", "penumbra"]) {
    test(`abrir un chat nuevo no sube el teclado (${theme})`, async ({ page, baseURL }, info) => {
      await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
      const { other, id } = await newChat(page, baseURL!, "Nico Con Un Nombre Largo");
      await page.goto(`/mensajes/${id}`);
      await expect(page.getByText(`Mandale un mensaje a ${other.name}`)).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Mensaje", exact: true })).not.toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
      await page.screenshot({ path: info.outputPath(`chat-nuevo-${theme}.png`) });
    });
  }
});
