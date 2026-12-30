import { expect, test } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

const OPENED = "Este grupo ahora es abierto: cualquiera puede entrar";

// Quién puede entrar directo lo prueba el API (apps/api/src/open-groups.test.ts): acá, el recorrido en pantalla.
test.use({ viewport: { width: 375, height: 812 }, serviceWorkers: "block" });

for (const theme of ["oscuro", "penumbra"] as const) {
  test(`crear un grupo abierto, entrar sin esperar y cerrarlo al editar (${theme})`, async ({ page, browser, baseURL }, info) => {
    const setup = (mode: string) => {
      localStorage.setItem("mortero:tema", mode);
      localStorage.setItem("mortero:avisos-oculto", String(Date.now()));
    };
    await page.addInitScript(setup, theme);
    await signIn(page, await createAccount(baseURL!, "Dueña"));
    const name = uniqueName("Grupo abierto");

    await page.goto("/grupos");
    await page.getByRole("button", { name: "Crear", exact: true }).click();
    const create = page.getByRole("dialog", { name: "Crear un grupo" });
    await create.getByRole("textbox", { name: "Nombre" }).fill(name);
    const toggle = create.getByRole("switch", { name: "Grupo abierto" });
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await expect(create.getByText(/Cualquiera entra sin esperar aprobación/)).toBeVisible();
    await page.screenshot({ path: info.outputPath("crear.png"), animations: "disabled" });
    await create.getByRole("button", { name: "Crear grupo", exact: true }).click();
    await expect(page).toHaveURL(/\/grupos\/[^/?]+$/);
    const groupPath = new URL(page.url()).pathname;

    const context = await browser.newContext({ baseURL, viewport: { width: 375, height: 812 }, serviceWorkers: "block" });
    try {
      const guest = await context.newPage();
      await guest.addInitScript(setup, theme);
      await signIn(guest, await createAccount(baseURL!, "Invitada"));
      await guest.goto(groupPath);
      await expect(guest.getByText("Es un grupo abierto: entrás sin esperar.")).toBeVisible();
      await guest.screenshot({ path: info.outputPath("entrar.png"), animations: "disabled" });
      await guest.getByRole("button", { name: "Entrar", exact: true }).click();
      await expect(guest.getByRole("button", { name: "Opciones del grupo" })).toBeVisible();
      await guest.goto(`${groupPath}/info`);
      await expect(guest.getByText("Grupo abierto: cualquiera entra sin esperar aprobación.")).toBeVisible();
      await guest.getByRole("button", { name: "Salir del grupo" }).click();
      await expect(guest.getByText(/podés volver cuando quieras/)).toBeVisible();
      const left = guest.waitForResponse((r) => r.url().endsWith("/leave") && r.ok());
      await guest.getByRole("button", { name: "Salir", exact: true }).click();
      await left;

      await page.goto(`${groupPath}/editar`);
      const edit = page.getByRole("switch", { name: "Grupo abierto" });
      await expect(edit).toHaveAttribute("aria-checked", "true");
      await edit.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("editar.png"), animations: "disabled" });
      await edit.click();
      await page.getByRole("button", { name: "Guardar cambios" }).click();
      await expect(page.getByRole("button", { name: "Guardado", exact: true })).toBeVisible();
      await page.reload();
      await expect(edit).toHaveAttribute("aria-checked", "false");

      await guest.goto(groupPath);
      await expect(guest.getByRole("button", { name: "Pedir ingreso", exact: true })).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test(`al abrir un grupo cerrado el chat lo avisa, y quien entra no ve lo de antes (${theme})`, async ({ page, browser, baseURL }, info) => {
    const setup = (mode: string) => {
      localStorage.setItem("mortero:tema", mode);
      localStorage.setItem("mortero:avisos-oculto", String(Date.now()));
    };
    const options = { baseURL, viewport: { width: 375, height: 812 }, serviceWorkers: "block" as const };
    const shot = (name: string) => ({ path: info.outputPath(`${name}.png`), animations: "disabled" as const });
    const secret = "Esto lo dije cuando éramos pocos";
    await page.addInitScript(setup, theme);
    await signIn(page, await createAccount(baseURL!, "Dueña"));
    const name = uniqueName("Grupo cerrado");
    const created = await page.request.post("/api/groups", { data: { name } });
    await expect(created).toBeOK();
    const { id } = await created.json();
    const setOpen = async (openToAll: boolean) => expect(await page.request.patch(`/api/groups/${id}`, { data: { openToAll } })).toBeOK();
    const said = await page.request.post(`/api/groups/${id}/messages`, { data: { body: secret } });
    await expect(said).toBeOK();
    const { message } = await said.json();

    const memberContext = await browser.newContext(options);
    const guestContext = await browser.newContext(options);
    try {
      const member = await memberContext.newPage();
      await member.addInitScript(setup, theme);
      const memberAccount = await createAccount(baseURL!, "Integrante");
      await signIn(member, memberAccount);
      await expect(await member.request.post(`/api/groups/${id}/requests`)).toBeOK();
      const { items } = await (await page.request.get(`/api/groups/${id}/requests`)).json();
      await expect(await page.request.post(`/api/groups/${id}/requests/${items[0].id}/accept`)).toBeOK();

      // Con el chat abierto, el aviso aparece solo; si se cierra, se va
      await member.goto(`/grupos/${id}`);
      const chat = member.getByRole("log", { name: "Mensajes del grupo" });
      await expect(chat.getByText(secret)).toBeVisible();
      await expect(chat.getByText(OPENED)).toHaveCount(0);
      // La conexión en vivo puede tardar un momento más que el historial: hasta que esté, se vuelve a abrir
      await expect(async () => {
        await setOpen(false);
        await setOpen(true);
        await expect(chat.getByText(OPENED)).toBeVisible({ timeout: 1000 });
      }).toPass();
      await setOpen(false);
      await expect(chat.getByText(OPENED)).toHaveCount(0);

      // Desde la lista, queda como algo sin leer
      await expect(await member.request.put(`/api/groups/${id}/read`)).toBeOK();
      await member.goto("/grupos");
      const row = member.getByRole("link", { name: new RegExp(name) });
      await expect(row).toBeVisible();
      await expect(row).not.toHaveClass(/gcard--unread/);
      await setOpen(true);
      await expect(row).toHaveClass(/gcard--unread/);
      await row.click();
      await expect(chat.getByText(OPENED)).toHaveCount(1);

      const guest = await guestContext.newPage();
      const received: string[] = [];
      guest.on("websocket", (ws) => ws.on("framereceived", ({ payload }) => received.push(String(payload))));
      await guest.addInitScript(setup, theme);
      await signIn(guest, await createAccount(baseURL!, "Invitada"));
      await guest.goto(`/grupos/${id}`);
      await guest.getByRole("button", { name: "Entrar", exact: true }).click();
      const guestChat = guest.getByRole("log", { name: "Mensajes del grupo" });
      await expect(guestChat.getByText(OPENED)).toBeVisible();
      await expect(guestChat.getByText("Nadie habló desde que se abrió")).toBeVisible();
      await expect(guestChat.getByText(secret)).toHaveCount(0);
      await guest.screenshot(shot("recien-entra"));

      // Una respuesta a lo de antes le llega en vivo, sin el texto que cita (tampoco por el socket)
      const answer = "Ahora somos más, ¡hola!";
      await expect(await member.request.post(`/api/groups/${id}/messages`, { data: { body: answer, replyToId: message.id } })).toBeOK();
      await expect(guestChat.getByText(answer)).toBeVisible();
      await expect(guestChat.getByText("Mensaje de antes de que se abriera")).toBeVisible();
      expect(received.some((frame) => frame.includes(answer))).toBe(true);
      expect(received.filter((frame) => frame.includes(secret))).toEqual([]);
      await guest.screenshot(shot("cita"));
      await guestChat.getByText("Mensaje de antes de que se abriera").click();
      await expect(guest.getByText("Ese mensaje es de antes de que el grupo se abriera.")).toBeVisible();

      // Quien ya estaba sigue viendo todo, con el aviso entre lo de antes y lo de después
      await expect(chat.locator(".quote__body")).toHaveText(secret);
      const text = await chat.innerText();
      expect(text.indexOf(secret)).toBeLessThan(text.indexOf(OPENED));
      expect(text.indexOf(OPENED)).toBeLessThan(text.indexOf(answer));
      expect(await chat.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await member.screenshot(shot("quien-ya-estaba"));

      await page.goto(`/grupos/${id}/editar`);
      const hint = page.getByText(/ve los mensajes desde que se abrió, no los anteriores/);
      await hint.scrollIntoViewIfNeeded();
      await expect(hint).toBeVisible();
      await page.screenshot(shot("editar-abierto"));
    } finally {
      await memberContext.close();
      await guestContext.close();
    }
  });
}
