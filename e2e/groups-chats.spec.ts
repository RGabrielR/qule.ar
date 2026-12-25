import { expect, test, type Page } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 } });

async function join(owner: Page, member: Page, groupId: string, headers: Record<string, string>) {
  const applied = await member.request.post(`/api/groups/${groupId}/requests`, { data: {}, headers });
  await expect(applied).toBeOK();
  const { id } = await applied.json();
  await expect(await owner.request.post(`/api/groups/${groupId}/requests/${id}/accept`, { headers })).toBeOK();
}

test("Mis grupos se ordena por el último mensaje y la barra cuenta grupos sin leer", async ({ page, browser, baseURL }) => {
  const headers = { Origin: baseURL! };
  const owner = await createAccount(baseURL!, "Lea Chats");
  const member = await createAccount(baseURL!, "Teo Chats");
  await signIn(page, owner);
  const ids: Record<string, string> = {};
  for (const name of ["Alfa Chats", "Zulu Chats"]) {
    const created = await page.request.post("/api/groups", { data: { name: uniqueName(name) }, headers });
    await expect(created).toBeOK();
    ids[name] = (await created.json()).id;
  }

  const memberPage = await browser.newPage({ baseURL, viewport: { width: 375, height: 812 } });
  try {
    await signIn(memberPage, member);
    for (const id of Object.values(ids)) await join(page, memberPage, id, headers);
    await memberPage.goto("/grupos");
    const groups = memberPage.locator(".glist a.gcard");
    const badge = memberPage.locator(".tabbar").getByRole("link", { name: /Grupos/ }).locator(".badge");
    // Sin mensajes todavía: el general arriba y después por nombre, sin nada sin leer
    await expect(groups.nth(1)).toContainText("Alfa Chats");
    await expect(badge).toHaveCount(0);
    await expect(memberPage.getByRole("button", { name: "Reordenar mis grupos" })).toHaveCount(0);

    // Llegan mensajes en vivo: el grupo sube y la barra cuenta grupos, no mensajes
    for (const body of ["Hola", "¿Están?"]) {
      await expect(await page.request.post(`/api/groups/${ids["Zulu Chats"]}/messages`, { data: { body }, headers })).toBeOK();
    }
    await expect(groups.nth(1)).toContainText("Zulu Chats");
    await expect(groups.nth(1).getByRole("img", { name: "Mensajes nuevos" })).toBeVisible();
    await expect(badge).toHaveText("1");
    await expect(await page.request.post(`/api/groups/${ids["Alfa Chats"]}/messages`, { data: { body: "Buenas" }, headers })).toBeOK();
    await expect(groups.nth(1)).toContainText("Alfa Chats");
    await expect(badge).toHaveText("2");

    // Abrir un grupo lo deja leído, también para el servidor
    await groups.filter({ hasText: "Zulu Chats" }).click();
    await expect(memberPage.getByText("¿Están?")).toBeVisible();
    await expect.poll(async () => {
      const list: { id: string; unread: boolean }[] = await (await memberPage.request.get("/api/groups")).json();
      return list.find((g) => g.id === ids["Zulu Chats"])?.unread;
    }).toBe(false);
    await memberPage.goto("/grupos");
    await expect(badge).toHaveText("1");
    await expect(groups.nth(1)).toContainText("Alfa Chats");
    await expect(groups.nth(2).getByRole("img", { name: "Mensajes nuevos" })).toHaveCount(0);

    // Mis propios mensajes no me dejan el grupo sin leer
    // La pantalla se acaba de recargar: si el mensaje sale antes de que la conexión en vivo entre al grupo, no se ve.
    // Por eso se manda de nuevo si hace falta.
    await expect(async () => {
      await expect(await memberPage.request.post(`/api/groups/${ids["Zulu Chats"]}/messages`, { data: { body: "Llego" }, headers })).toBeOK();
      await expect(groups.nth(1)).toContainText("Zulu Chats", { timeout: 2000 });
    }).toPass({ timeout: 10_000 });
    await expect(groups.nth(1).getByRole("img", { name: "Mensajes nuevos" })).toHaveCount(0);
    await expect(badge).toHaveText("1");
  } finally {
    await memberPage.close();
  }
});

test("las solicitudes e invitaciones van en su propia solapa", async ({ page, browser, baseURL }) => {
  const headers = { Origin: baseURL! };
  const owner = await createAccount(baseURL!, "Ema Solapa");
  const applicant = await createAccount(baseURL!, "Gael Solapa");
  await signIn(page, owner);
  const groupName = uniqueName("Grupo con solicitudes");
  const created = await page.request.post("/api/groups", { data: { name: groupName }, headers });
  await expect(created).toBeOK();
  const { id } = await created.json();

  const applicantPage = await browser.newPage({ baseURL });
  try {
    await signIn(applicantPage, applicant);
    await expect(await applicantPage.request.post(`/api/groups/${id}/requests`, { data: {}, headers })).toBeOK();
  } finally {
    await applicantPage.close();
  }

  await page.goto("/grupos");
  // En la lista de grupos no aparece nada de solicitudes; la barra avisa con un punto, sin número
  await expect(page.getByRole("heading", { name: "Piden entrar a tus grupos" })).toHaveCount(0);
  await expect(page.locator(".tabbar").getByLabel("Solicitudes pendientes")).toBeVisible();
  const pendingTab = page.getByRole("tab", { name: "Solicitudes 1" });
  await pendingTab.click();
  await expect(page).toHaveURL(/ver=solicitudes/);
  await expect(page.getByRole("heading", { name: "Piden entrar a tus grupos" })).toBeVisible();
  await page.getByRole("link", { name: new RegExp(groupName) }).click();
  await expect(page.getByRole("heading", { name: "Solicitudes", exact: true })).toBeVisible();
  await expect(page.getByText(applicant.name)).toBeVisible();
});

test("silenciar un grupo lo saca del número de la barra en el momento, y sin avisos de grupos no hay número", async ({ page, browser, baseURL }) => {
  const headers = { Origin: baseURL! };
  const owner = await createAccount(baseURL!, "Ivo Silencio");
  const member = await createAccount(baseURL!, "Uma Silencio");
  await signIn(page, owner);
  const ids: string[] = [];
  for (const name of ["Grupo ruidoso", "Grupo tranqui"]) {
    const created = await page.request.post("/api/groups", { data: { name: uniqueName(name) }, headers });
    await expect(created).toBeOK();
    ids.push((await created.json()).id);
  }

  const memberPage = await browser.newPage({ baseURL, viewport: { width: 375, height: 812 } });
  try {
    await signIn(memberPage, member);
    for (const id of ids) await join(page, memberPage, id, headers);
    const badge = memberPage.locator(".tabbar").getByRole("link", { name: /Grupos/ }).locator(".badge");
    const say = (id: string, body: string) => page.request.post(`/api/groups/${id}/messages`, { data: { body }, headers });

    for (const id of ids) await expect(await say(id, "Hola")).toBeOK();
    await memberPage.goto("/mensajes");
    await expect(badge).toHaveText("2");

    // Silencia el ruidoso desde Info y vuelve a Mensajes, sin pasar por la lista de grupos
    await memberPage.goto(`/grupos/${ids[0]}/info`);
    await memberPage.getByRole("switch", { name: "Avisos de este grupo" }).click();
    await expect(memberPage.getByRole("switch", { name: "Avisos de este grupo" })).toHaveAttribute("aria-checked", "false");
    await memberPage.getByRole("link", { name: "Mensajes", exact: true }).click();
    await expect(badge).toHaveText("1");
    // Los mensajes nuevos del grupo silenciado no vuelven a sumarlo
    await expect(await say(ids[0], "¿Hay alguien?")).toBeOK();
    await expect(await say(ids[0], "Holaaa")).toBeOK();
    await memberPage.waitForTimeout(500);
    await expect(badge).toHaveText("1");

    // Con los avisos de grupos apagados en Configuración, la barra no muestra número
    await expect(await memberPage.request.put("/api/me/notificaciones", { data: { grupos: false }, headers })).toBeOK();
    await memberPage.reload();
    await expect(memberPage.locator(".tabbar").getByRole("link", { name: /Grupos/ })).toBeVisible();
    await expect(badge).toHaveCount(0);
  } finally {
    await memberPage.close();
  }
});

test("mantener apretado un grupo de Mis grupos lo selecciona para silenciarlo o salir sin entrar", async ({ page, browser, baseURL }) => {
  const headers = { Origin: baseURL! };
  const owner = await createAccount(baseURL!, "Pia Apretado");
  const member = await createAccount(baseURL!, "Leo Apretado");
  await signIn(page, owner);
  const groupName = uniqueName("Grupo apretado");
  const created = await page.request.post("/api/groups", { data: { name: groupName }, headers });
  await expect(created).toBeOK();
  const id = (await created.json()).id as string;

  const memberPage = await browser.newPage({ baseURL, viewport: { width: 375, height: 812 } });
  try {
    await signIn(memberPage, member);
    await join(page, memberPage, id, headers);
    await expect(await page.request.post(`/api/groups/${id}/messages`, { data: { body: "Hola" }, headers })).toBeOK();
    await memberPage.goto("/grupos");
    const row = memberPage.locator(".glist a.gcard", { hasText: groupName });
    const badge = memberPage.locator(".tabbar").getByRole("link", { name: /Grupos/ }).locator(".badge");
    await expect(badge).toHaveText("1");

    // Mantener apretado lo selecciona (como en Mensajes) y no entra al grupo
    const box = (await row.boundingBox())!;
    await memberPage.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await memberPage.mouse.down();
    await memberPage.waitForTimeout(700);
    await memberPage.mouse.up();
    const bar = memberPage.locator(".topbar--select");
    await expect(bar).toContainText("1 seleccionado");
    await expect(memberPage.locator(".glist__row--selected")).toHaveCount(1);
    await expect(memberPage).toHaveURL(/\/grupos$/);
    // Tocar otro lo suma; tocarlo de nuevo lo saca
    const general = memberPage.locator(".glist a.gcard").first();
    await general.click();
    await expect(bar).toContainText("2 seleccionados");
    await expect(memberPage).toHaveURL(/\/grupos$/);
    await general.click();
    await expect(bar).toContainText("1 seleccionado");

    await bar.getByRole("button", { name: "Silenciar" }).click();
    await expect(bar).toHaveCount(0);
    await expect(row.getByRole("img", { name: "Grupo silenciado" })).toBeVisible();
    await expect(badge).toHaveCount(0);
    const info = await memberPage.request.get(`/api/groups/${id}`);
    expect((await info.json()).muted).toBe(true);

    // Con el teclado (Shift+F10) sigue el menú, y el general no ofrece salir
    const menu = memberPage.getByRole("menu", { name: "Opciones de Grupo apretado" });
    await general.focus();
    await memberPage.keyboard.press("Shift+F10");
    const generalMenu = memberPage.getByRole("menu");
    await expect(generalMenu.getByRole("menuitem", { name: "Silenciar" })).toBeVisible();
    await expect(generalMenu.getByRole("menuitem", { name: "Salir del grupo" })).toHaveCount(0);
    await memberPage.keyboard.press("Escape");

    await row.focus();
    await memberPage.keyboard.press("Shift+F10");
    await menu.getByRole("menuitem", { name: "Salir del grupo" }).click();
    const dialog = memberPage.getByRole("dialog", { name: `¿Salir de ${groupName}?` });
    await dialog.getByRole("button", { name: "Salir" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(row).toHaveCount(0);
    expect((await (await memberPage.request.get(`/api/groups/${id}`)).json()).role).toBeNull();
  } finally {
    await memberPage.close();
  }
});
