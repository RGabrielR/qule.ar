import { expect, test } from "@playwright/test";
import { createAccount, openProfile, signIn, uniqueName } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 } });

test("los enlaces de grupos piden 24 h de cuenta, muestran el dominio y se abren solo al confirmar", async ({ page, context, baseURL }) => {
  const sender = await createAccount(baseURL!, "Ana Enlaces");
  await signIn(page, sender);
  const headers = { Origin: baseURL! };
  const created = await page.request.post("/api/groups", {
    data: { name: "Grupo de enlaces" }, headers,
  });
  await expect(created).toBeOK();
  const { id } = await created.json();
  const group = await page.request.get(`/api/groups/${id}`);
  await expect(group).toBeOK();
  const { rules } = await group.json();
  await expect(await page.request.patch(`/api/groups/${id}`, {
    data: { rules: { ...rules, newAccountHours: 0 } }, headers,
  })).toBeOK();

  const destination = "https://example.test/guia_(grupo)";
  const body = `Mirá (${destination}), o www.example.test/otra.\nEl texto sigue: javascript:alert(1).`;
  let requests = 0;
  await context.route("https://example.test/**", async (route) => {
    requests++;
    await route.fulfill({ contentType: "text/html; charset=utf-8", body: "<h1>Página externa</h1>" });
  });

  await expect(await page.request.post(`/api/groups/${id}/messages`, { data: { body }, headers })).toBeOK();
  const path = `/grupos/${id}`;
  await page.goto(path);
  const message = page.getByRole("log").getByText("El texto sigue:", { exact: false });

  // Una cuenta de menos de 24 h no manda links tocables, tampoco en los grupos (ni en el general)
  await expect(message).toHaveCount(1);
  await expect(message.getByRole("button")).toHaveCount(0);

  // Probá el diálogo con un mensaje habilitado, sin esperar a que la cuenta cumpla 24 h
  await page.route(`**/api/groups/${id}/messages`, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const history = await response.json();
    for (const m of history.messages) m.canOpenLinks = true;
    await route.fulfill({ response, json: history });
  });
  await page.reload();
  const external = message.getByRole("button", { name: destination, exact: true });
  const www = message.getByRole("button", { name: "www.example.test/otra", exact: true });
  await expect(message).toHaveCount(1);
  expect(await message.textContent()).toBe(body);
  await expect(message.getByRole("button")).toHaveCount(2);
  expect(requests).toBe(0);

  const dialog = page.getByRole("dialog", { name: "Abrir enlace externo" });
  const cancel = dialog.getByRole("button", { name: "Cancelar", exact: true });
  const proceed = dialog.getByRole("button", { name: "Continuar", exact: true });
  await www.click();
  await expect(dialog).toHaveAccessibleDescription("Vas a salir de qule.ar a www.example.test.");
  await expect(cancel).toBeFocused();
  await cancel.click();
  await expect(dialog).toBeHidden();
  await expect(www).toBeFocused();
  expect(context.pages()).toHaveLength(1);

  await external.click();
  await expect(dialog).toHaveAccessibleDescription("Vas a salir de qule.ar a example.test.");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(external).toBeFocused();
  expect(context.pages()).toHaveLength(1);
  expect(requests).toBe(0);

  await page.keyboard.press("Enter");
  await expect(proceed).toBeVisible();
  expect(requests).toBe(0);
  const popupPromise = page.waitForEvent("popup");
  await proceed.click();
  const popup = await popupPromise;
  await expect(popup.getByRole("heading", { name: "Página externa" })).toBeVisible();
  await expect(popup).toHaveURL(destination);
  expect(await popup.evaluate(() => ({ noOpener: window.opener === null, referrer: document.referrer })))
    .toEqual({ noOpener: true, referrer: "" });
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(new URL(path, baseURL!).href);
  expect(requests).toBe(1);
  await popup.close();
});

test("los enlaces privados de una cuenta nueva se muestran como texto al llegar y en el historial", async ({ page, browser, baseURL }) => {
  const sender = await createAccount(baseURL!, "Ana Privados");
  const recipient = await createAccount(baseURL!, "Sol Privados");
  await signIn(page, sender);
  await openProfile(page, recipient);
  await page.getByRole("button", { name: "Mandar mensaje" }).click();
  await expect(page).toHaveURL(/\/mensajes\/[^/]+$/);
  const path = new URL(page.url()).pathname;
  const recipientContext = await browser.newContext({ baseURL, viewport: page.viewportSize() });
  try {
    const recipientPage = await recipientContext.newPage();
    await recipientPage.addInitScript(() => localStorage.setItem("mortero:tema", "penumbra"));
    await signIn(recipientPage, recipient);
    await recipientPage.goto(path);
    await expect(recipientPage.locator("html")).toHaveAttribute("data-theme", "penumbra");
    await expect(recipientPage.getByRole("link", { name: new RegExp(sender.name) })).toBeVisible();
    await expect(recipientPage.getByRole("log")).toBeVisible();

    const body = "Mirá https://example.test/guia o www.example.test/otra.";
    await page.getByRole("textbox", { name: "Mensaje", exact: true }).fill(body);
    await page.getByRole("button", { name: "Mandar", exact: true }).click();
    for (const chat of [page, recipientPage]) {
      const message = chat.getByRole("log").getByText(body, { exact: true });
      await expect(message).toBeVisible();
      await expect(message.getByRole("link")).toHaveCount(0);
      await expect(message.getByRole("button")).toHaveCount(0);
    }

    await recipientPage.reload();
    const stored = recipientPage.getByRole("log").getByText(body, { exact: true });
    await expect(stored).toBeVisible();
    await expect(stored.getByRole("link")).toHaveCount(0);
    await expect(stored.getByRole("button")).toHaveCount(0);

    // Probá el diálogo en privados con un mensaje habilitado, sin esperar a que la cuenta cumpla 24 h.
    const endpoint = path.replace("/mensajes/", "/api/conversations/") + "/messages";
    await recipientPage.route(`**${endpoint}`, async (route) => {
      const response = await route.fetch();
      const history = await response.json();
      history.messages[0].canOpenLinks = true;
      await route.fulfill({ response, json: history });
    });
    await recipientPage.reload();
    await stored.getByRole("button", { name: "https://example.test/guia", exact: true }).click();
    const dialog = recipientPage.getByRole("dialog", { name: "Abrir enlace externo" });
    await expect(dialog).toHaveAccessibleDescription("Vas a salir de qule.ar a example.test.");
    await expect(recipientPage.locator("html")).toHaveAttribute("data-theme", "penumbra");
    await dialog.getByRole("button", { name: "Cancelar", exact: true }).click();
    await expect(dialog).toBeHidden();
    // Al conectarse, el chat puede pedir el historial otra vez: que no quede un pedido a medias al terminar
    await recipientPage.unrouteAll({ behavior: "ignoreErrors" });
  } finally {
    await recipientContext.close();
  }
});

test("los enlaces a qule.ar abren la pantalla adentro de la app, sin el aviso de salir", async ({ page, baseURL }) => {
  const sender = await createAccount(baseURL!, "Ana Internos");
  await signIn(page, sender);
  const headers = { Origin: baseURL! };
  const created = await page.request.post("/api/groups", { data: { name: uniqueName("Grupo de internos") }, headers });
  await expect(created).toBeOK();
  const { id } = await created.json();
  const group = await page.request.get(`/api/groups/${id}`);
  const { rules } = await group.json();
  await expect(await page.request.patch(`/api/groups/${id}`, {
    data: { rules: { ...rules, newAccountHours: 0 } }, headers,
  })).toBeOK();

  const info = new URL(`/grupos/${id}/info`, baseURL!).href;
  const body = `Pasá por ${info} o por https://qule.ar/grupos/general/info.`;
  await expect(await page.request.post(`/api/groups/${id}/messages`, { data: { body }, headers })).toBeOK();
  await page.route(`**/api/groups/${id}/messages`, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const history = await response.json();
    for (const m of history.messages) m.canOpenLinks = true;
    await route.fulfill({ response, json: history });
  });

  const path = `/grupos/${id}`;
  await page.goto(path);
  const message = page.getByRole("log").getByText("Pasá por", { exact: false });
  await expect(message.getByRole("link")).toHaveCount(2);
  await expect(message.getByRole("button")).toHaveCount(0);

  await message.getByRole("link", { name: info, exact: true }).click();
  await expect(page).toHaveURL(info);
  await expect(page.getByRole("dialog", { name: "Abrir enlace externo" })).toHaveCount(0);

  await page.goto(path);
  await message.getByRole("link", { name: "https://qule.ar/grupos/general/info", exact: true }).click();
  await expect(page).toHaveURL(new URL("/grupos/general/info", baseURL!).href);
  await expect(page.getByRole("dialog", { name: "Abrir enlace externo" })).toHaveCount(0);
});

test("un enlace que figura en las listas de phishing no se abre, y los acortados avisan", async ({ page, context, baseURL }) => {
  const sender = await createAccount(baseURL!, "Ana Peligros");
  await signIn(page, sender);
  const headers = { Origin: baseURL! };
  const created = await page.request.post("/api/groups", { data: { name: uniqueName("Grupo de peligros") }, headers });
  await expect(created).toBeOK();
  const { id } = await created.json();
  const { rules } = await (await page.request.get(`/api/groups/${id}`)).json();
  await expect(await page.request.patch(`/api/groups/${id}`, {
    data: { rules: { ...rules, newAccountHours: 0 } }, headers,
  })).toBeOK();

  const body = "Entrá a https://banco.estafa.test/login o a https://bit.ly/abc";
  await expect(await page.request.post(`/api/groups/${id}/messages`, { data: { body }, headers })).toBeOK();
  await page.route(`**/api/groups/${id}/messages`, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const history = await response.json();
    for (const m of history.messages) m.canOpenLinks = true;
    await route.fulfill({ response, json: history });
  });
  // Las listas reales no se bajan en las pruebas: el servidor contesta como si el dominio figurara
  const checked: string[] = [];
  await page.route("**/api/links/check", async (route) => {
    const { url } = route.request().postDataJSON() as { url: string };
    checked.push(url);
    await route.fulfill({ json: { dangerous: url.includes("estafa.test") } });
  });

  await page.goto(`/grupos/${id}`);
  const message = page.getByRole("log").getByText("Entrá a", { exact: false });
  const dialog = page.getByRole("dialog", { name: "Abrir enlace externo" });

  await message.getByRole("button", { name: "https://banco.estafa.test/login", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText(/figura en listas de sitios de estafas/);
  await expect(dialog.getByRole("button", { name: "Continuar" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Volver", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(context.pages()).toHaveLength(1);

  await message.getByRole("button", { name: "https://bit.ly/abc", exact: true }).click();
  await expect(dialog.getByText("Es un link acortado: no se ve adónde lleva de verdad.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Continuar", exact: true })).toBeEnabled();
  await dialog.getByRole("button", { name: "Cancelar", exact: true }).click();
  expect(checked).toEqual(["https://banco.estafa.test/login", "https://bit.ly/abc"]);
});

test("los enlaces a las pantallas de la cuenta, o que salen con doble barra, llevan el aviso", async ({ page, baseURL }) => {
  const sender = await createAccount(baseURL!, "Ana Cuenta");
  await signIn(page, sender);
  const headers = { Origin: baseURL! };
  const created = await page.request.post("/api/groups", { data: { name: uniqueName("Grupo de cuenta") }, headers });
  const { id } = await created.json();
  const { rules } = await (await page.request.get(`/api/groups/${id}`)).json();
  await expect(await page.request.patch(`/api/groups/${id}`, {
    data: { rules: { ...rules, newAccountHours: 0 } }, headers,
  })).toBeOK();
  const urls = ["https://qule.ar//otro.example/hola", "https://qule.ar/entrar", "https://qule.ar/Nueva-Clave?token=1", "https://qule.ar/%65ntrar"];
  await expect(await page.request.post(`/api/groups/${id}/messages`, { data: { body: `Mirá ${urls.join(" y ")}` }, headers })).toBeOK();
  await page.route(`**/api/groups/${id}/messages`, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const history = await response.json();
    for (const m of history.messages) m.canOpenLinks = true;
    await route.fulfill({ response, json: history });
  });
  await page.goto(`/grupos/${id}`);
  const message = page.getByRole("log").getByText("Mirá", { exact: false });
  await expect(message.getByRole("button")).toHaveCount(urls.length);
  await expect(message.getByRole("link")).toHaveCount(0);
  await message.getByRole("button", { name: urls[1], exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Abrir enlace externo" })).toBeVisible();
});
