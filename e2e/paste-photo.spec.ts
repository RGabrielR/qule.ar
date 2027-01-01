import { expect, test, type Page } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

// Mandar fotos desde la compu: pegadas o arrastradas al chat, con una vista previa antes de mandarlas
test.use({ viewport: { width: 1280, height: 800 } });

/** Pega o suelta archivos como lo hace el navegador. `text` es el texto que viene junto en lo copiado. */
async function give(page: Page, how: "paste" | "drop" | "dragover", files: { name: string; type: string }[], text = "") {
  return page.evaluate(async ({ how, files, text }) => {
    const data = new DataTransfer();
    for (const { name, type } of files) {
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 420;
      const draw = canvas.getContext("2d")!;
      draw.fillStyle = "teal";
      draw.fillRect(0, 0, 640, 420);
      draw.fillStyle = "gold";
      draw.fillRect(180, 110, 280, 200);
      const blob = await new Promise<Blob | null>((resolve) => { canvas.toBlob(resolve, "image/png"); });
      data.items.add(new File([blob!], name, { type }));
    }
    if (text) data.setData("text/plain", text);
    const target = document.activeElement ?? document.body;
    const options = { bubbles: true, cancelable: true };
    const event = how === "paste" ? new ClipboardEvent("paste", { ...options, clipboardData: data }) : new DragEvent(how, { ...options, dataTransfer: data });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  }, { how, files, text });
}
const PNG = { name: "playa.png", type: "image/png" };

async function openChat(page: Page, baseURL: string) {
  const me = await createAccount(baseURL, "Ana Pega");
  const other = await createAccount(baseURL, "Beto Recibe");
  await signIn(page, me);
  const { people } = await (await page.request.get("/api/nearby")).json() as { people: { id: string; name: string }[] };
  const userId = people.find((p) => p.name === other.name)!.id;
  const opened = await page.request.post("/api/conversations", { data: { userId }, headers: { Origin: baseURL } });
  await expect(opened).toBeOK();
  const { id } = await opened.json();
  await page.goto(`/mensajes/${id}`);
  await expect(page.getByRole("textbox", { name: "Mensaje", exact: true })).toHaveAttribute("placeholder", "Escribí un mensaje o pegá una foto…");
  return { other };
}

test("pegar o arrastrar una foto la muestra antes de mandarla", async ({ page, baseURL }) => {
  const { other } = await openChat(page, baseURL!);
  const dialog = page.getByRole("dialog", { name: `Mandar foto a ${other.name}` });
  // Mientras sale, la hoja ya no cuenta como diálogo: esto espera a que termine de irse
  const sheet = page.locator(".photo-preview");
  const photos = page.getByRole("button", { name: "Abrir foto" });
  const input = page.getByRole("textbox", { name: "Mensaje", exact: true });

  // Se entera por el botón, que dice "Foto", y por el menú
  const button = page.getByRole("button", { name: "Mandar foto" });
  await expect(button).toContainText("Foto");
  await button.click();
  await expect(page.getByText(/También podés arrastrar una foto al chat o pegarla con (Ctrl|⌘) \+ V\./)).toBeVisible();

  // Cancelar no manda nada y lo que estaba escrito queda
  await input.fill("Mirá esto");
  expect(await give(page, "paste", [PNG])).toBe(true);
  await expect(dialog.getByRole("img", { name: "La foto que vas a mandar" })).toBeVisible();
  await dialog.getByRole("button", { name: "Cancelar" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(photos).toHaveCount(0);
  await expect(input).toHaveValue("Mirá esto");

  // Un archivo copiado trae además su nombre como texto. Con Enter se manda.
  await give(page, "paste", [PNG], "playa.png");
  await expect(dialog.getByRole("img")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(photos).toHaveCount(1);
  await expect(sheet).toHaveCount(0);

  // Arrastrada, con el cartel que dice dónde soltarla, y como foto temporal
  await give(page, "dragover", [PNG]);
  await expect(page.getByText("Soltá la foto acá")).toBeVisible();
  expect(await give(page, "drop", [PNG, { ...PNG, name: "otra.png" }])).toBe(true);
  await expect(page.getByText("Soltá la foto acá")).toHaveCount(0);
  await expect(dialog.getByText("Elegiste 2: va de a una, esta es la primera.")).toBeVisible();
  await dialog.getByRole("checkbox", { name: /Foto temporal/ }).check();
  await dialog.getByRole("button", { name: "Mandar" }).click();
  await expect(page.getByText("Foto temporal · sin abrir")).toBeVisible();
  await expect(photos).toHaveCount(1);
});

test("al pegar texto o soltar otro archivo no se manda ninguna foto", async ({ page, baseURL }) => {
  await openChat(page, baseURL!);
  await page.getByRole("textbox", { name: "Mensaje", exact: true }).focus();
  // Las planillas copian las celdas como texto y también como imagen: se pega el texto
  expect(await give(page, "paste", [PNG], "Total\t1200")).toBe(false);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // Soltar un documento avisa, y no lo abre en la pestaña
  expect(await give(page, "drop", [{ name: "cv.pdf", type: "application/pdf" }])).toBe(true);
  await expect(page.getByText("Solo se pueden mandar fotos.")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("en un grupo, solo donde se pueden mandar fotos", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Dueño Fotos"));
  const name = uniqueName("Fotos desde la compu");
  const created = await page.request.post("/api/groups", { data: { name }, headers: { Origin: baseURL! } });
  await expect(created).toBeOK();
  const { id } = await created.json();
  const input = page.getByRole("textbox", { name: `Mensaje para #${name}` });

  await page.goto(`/grupos/${id}`);
  await expect(input).toHaveAttribute("placeholder", "Escribí un mensaje…");
  expect(await give(page, "paste", [PNG])).toBe(false);
  // Aunque no se pueda mandar, soltarla no saca a la persona del chat
  expect(await give(page, "drop", [PNG])).toBe(true);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // El piloto de fotos se prende con una variable del servidor: acá se simula
  await page.route((url) => url.pathname === `/api/groups/${id}`, async (route) => {
    await route.fulfill({ json: { ...(await (await route.fetch()).json()), photoPilot: true } });
  });
  let sent = 0;
  await page.route((url) => url.pathname === `/api/groups/${id}/messages/photo`, async (route) => {
    sent += 1;
    await route.fulfill({ status: 400, json: { error: "Hasta acá llega la prueba" } });
  });
  await page.reload();
  await expect(input).toHaveAttribute("placeholder", "Escribí un mensaje o pegá una foto…");
  await give(page, "paste", [PNG]);
  const dialog = page.getByRole("dialog", { name: `Mandar foto a #${name}` });
  await expect(dialog.getByRole("img")).toBeVisible();
  await expect(dialog.getByRole("checkbox")).toHaveCount(0);
  expect(sent).toBe(0);
  await dialog.getByRole("button", { name: "Mandar" }).click();
  await expect(page.getByText("Hasta acá llega la prueba")).toBeVisible();
  expect(sent).toBe(1);
});

test("en el celular todo sigue igual", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signIn(page, await createAccount(baseURL!, "Celu Fotos"));
  const created = await page.request.post("/api/groups", { data: { name: uniqueName("En el celu") }, headers: { Origin: baseURL! } });
  const { id } = await created.json();
  await page.route((url) => url.pathname === `/api/groups/${id}`, async (route) => {
    await route.fulfill({ json: { ...(await (await route.fetch()).json()), photoPilot: true } });
  });
  await page.goto(`/grupos/${id}`);
  await expect(page.getByRole("button", { name: "Mandar foto" })).not.toContainText("Foto");
  await expect(page.getByRole("textbox")).toHaveAttribute("placeholder", "Escribí un mensaje…");
});
