import { expect, test } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

test("un grupo recién creado ofrece invitar gente, y con alguien más invita a hablar", async ({ page, baseURL }) => {
  const guest = await createAccount(baseURL!, "Sol Primera");
  await signIn(page, await createAccount(baseURL!, "Ana Estrena"));
  const name = uniqueName("Recién armado");
  await page.goto("/grupos");
  await page.getByRole("button", { name: /Crear/ }).click();
  await page.getByRole("dialog").getByLabel("Nombre").fill(name);
  await page.getByRole("dialog").getByRole("button", { name: "Crear grupo" }).click();

  const chat = page.getByRole("log", { name: "Mensajes del grupo" });
  await expect(chat.getByText("Por ahora estás solo vos")).toBeVisible();
  await chat.getByRole("button", { name: "Invitar gente" }).click();
  const picker = page.getByRole("dialog", { name: `Invitar a ${name}` });
  await picker.getByRole("searchbox", { name: "Buscar gente" }).fill(guest.name);
  await picker.getByRole("listitem").filter({ hasText: guest.name }).getByRole("button", { name: "Invitar", exact: true }).click();
  await expect(picker.getByText("Invitación enviada")).toBeVisible();
  await picker.getByRole("button", { name: "Listo", exact: true }).click();
  await expect(picker).toHaveCount(0);

  // Con otra persona adentro, el chat vacío vuelve a invitar a hablar
  await page.route(/\/api\/groups\/[^/]+$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), memberCount: 2 } });
  });
  await page.reload();
  await expect(chat.getByText("Todavía no habló nadie")).toBeVisible();
  await expect(chat.getByRole("button", { name: "Invitar gente" })).toHaveCount(0);
});
