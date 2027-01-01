import { expect, request, test, type Page } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

test("Volver desde un grupo deja la búsqueda y la pestaña como estaban", async ({ page, baseURL }) => {
  const owner = await createAccount(baseURL!, "Dueña Vuelta");
  const viewer = await createAccount(baseURL!, "Visita Vuelta");
  const word = `Vuelta${owner.email.slice(0, 6)}`;

  const api = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  try {
    await expect(await api.post("/api/auth/sign-in/email", { data: { email: owner.email, password: owner.password } })).toBeOK();
    await expect(await api.post("/api/groups", { data: { name: `Club ${word}`, description: "Para probar el volver" } })).toBeOK();
  } finally {
    await api.dispose();
  }

  await signIn(page, viewer);
  await page.getByRole("link", { name: "Grupos", exact: true }).click();
  await page.getByRole("tab", { name: "Todos los grupos" }).click();
  await page.getByRole("searchbox", { name: "Buscar grupos" }).fill(word);
  await expect(page).toHaveURL(new RegExp(`q=${word}`));

  await page.getByRole("link", { name: new RegExp(`Club ${word}`) }).click();
  await expect(page).toHaveURL(/\/grupos\/[^/?]+/);
  await page.getByRole("button", { name: /^Volver/ }).first().click();

  await expect(page.getByRole("tab", { name: "Todos los grupos" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("searchbox", { name: "Buscar grupos" })).toHaveValue(word);
  await expect(page.getByRole("link", { name: new RegExp(`Club ${word}`) })).toBeVisible();
});

test("Volver a la lista de grupos recupera el scroll", async ({ page, baseURL }) => {
  const viewer = await createAccount(baseURL!, "Scroll Vuelta");
  await page.setViewportSize({ width: 375, height: 500 });
  // Una lista fija: con la del servidor, el largo depende de qué otras pruebas ya crearon grupos
  const groups = Array.from({ length: 40 }, (_, i) => ({
    id: `demo-${i}`, name: `Grupo ${i + 1}`, description: "Un grupo de prueba", photo: null, isGeneral: false, tags: [], members: 100 - i, role: null,
  }));
  await page.route(/\/api\/groups\/all\?/, (route) => route.fulfill({ json: { groups, nextOffset: null } }));
  await signIn(page, viewer);
  await page.getByRole("link", { name: "Grupos", exact: true }).click();
  await page.getByRole("tab", { name: "Todos los grupos" }).click();
  await expect(page.getByText("Grupo 40", { exact: true })).toBeAttached();

  // Con la lista bajada, ir a Mensajes y volver a Grupos
  const scrolled = await page.locator(".page").evaluate((el) => {
    el.scrollTop = 1200;
    el.dispatchEvent(new Event("scroll"));
    return el.scrollTop;
  });
  expect(scrolled).toBe(1200);
  await page.getByRole("link", { name: "Mensajes", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Mensajes" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("tab", { name: "Todos los grupos" })).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => page.locator(".page").evaluate((el) => el.scrollTop)).toBe(scrolled);
});

const at = (n: number) => new Date(1_700_000_000_000 + n * 60_000).toISOString();
const isShown = (page: Page, text: string) => page.getByText(text, { exact: true }).evaluate((el) => {
  const list = el.closest(".chat__list")!.getBoundingClientRect();
  return Math.round(el.getBoundingClientRect().top - list.top);
});

/** Contesta los mensajes de un chat con `total` mensajes, de a 50, como el servidor. */
async function mockHistory(page: Page, url: string, total: () => number, message: (n: number) => object, cursor: (query: URLSearchParams) => number | null) {
  await page.route(url, async (route) => {
    const query = new URL(route.request().url()).searchParams;
    const around = query.get("around");
    // Más lento que el historial, como con mala señal: la búsqueda sigue en camino cuando llega lo último
    if (around) await new Promise((resolve) => setTimeout(resolve, 400));
    const end = around ? Math.min(total(), Number(around) + 25) : cursor(query) ?? total();
    const start = Math.max(0, end - 50);
    await route.fulfill({ json: {
      messages: Array.from({ length: end - start }, (_, i) => message(start + i)), queued: [], hasMore: start > 0, hasNewer: end < total(),
    } });
  });
}

test("Volver de un perfil deja el chat del grupo donde estaba, y abrirlo de nuevo muestra lo último", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  const other = await createAccount(baseURL!, "Autora Vuelta");
  const api = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  let authorId = "";
  try {
    await expect(await api.post("/api/auth/sign-in/email", { data: { email: other.email, password: other.password } })).toBeOK();
    authorId = (await (await api.get("/api/me")).json()).user.id;
  } finally {
    await api.dispose();
  }
  await signIn(page, await createAccount(baseURL!, "Lectora Vuelta"));
  let total = 200;
  await mockHistory(page, "**/api/groups/general/messages*", () => total, (n) => ({
    id: String(n), body: `Mensaje ${n}`, author: { id: authorId, name: `Autora ${n}` }, scheduledAt: at(n * 10),
  }), (query) => (query.has("before") ? Number(query.get("cursorId")) : null));

  await page.goto("/grupos");
  await page.locator('a[href="/grupos/general"]').first().click();
  await expect(page.getByText("Mensaje 199", { exact: true })).toBeInViewport();

  const visit = async (n: number) => {
    await page.getByText(`Mensaje ${n}`, { exact: true }).evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(100);
    const before = await isShown(page, `Mensaje ${n}`);
    await page.locator(`#gm-${n}`).getByRole("link", { name: /^Ver perfil/ }).click();
    await expect(page.getByRole("heading", { name: other.name })).toBeVisible();
    return before;
  };
  const back = () => page.getByRole("button", { name: /^Volver/ }).first().click();

  // Entre lo último que ya estaba cargado
  let before = await visit(170);
  await back();
  await expect.poll(() => isShown(page, "Mensaje 170").then((top) => Math.abs(top - before))).toBeLessThanOrEqual(2);
  await expect(page.getByRole("button", { name: "Ir al último mensaje" })).toBeVisible();

  // Más arriba, en una página anterior, y con el botón de Atrás del sistema
  for (let i = 0; i < 2; i++) {
    const older = page.getByRole("button", { name: "Ver mensajes anteriores" });
    const count = await page.locator(".gmsg").count();
    await older.click();
    await expect(page.locator(".gmsg")).toHaveCount(count + 50);
  }
  before = await visit(70);
  await page.goBack();
  await expect.poll(() => isShown(page, "Mensaje 70").then((top) => Math.abs(top - before))).toBeLessThanOrEqual(2);

  // Mientras tanto llegó más de una página de mensajes nuevos
  before = await visit(70);
  total = 300;
  await back();
  await expect(page.getByText("Mensaje 70", { exact: true })).toBeInViewport();
  await page.waitForTimeout(500);
  expect(Math.abs(await isShown(page, "Mensaje 70") - before)).toBeLessThanOrEqual(2);

  // Volver a la lista y abrirlo de nuevo: lo último, como siempre
  await back();
  await page.locator('a[href="/grupos/general"]').first().click();
  await expect(page.getByText("Mensaje 299", { exact: true })).toBeInViewport();
});

test("Volver del perfil deja el chat privado donde estaba", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await signIn(page, await createAccount(baseURL!, "Privada Vuelta"));
  const { user } = await (await page.request.get("/api/me")).json();
  await page.route("**/api/conversations/c1", (route) => route.fulfill({ json: { id: "c1", muted: false, other: { id: user.id, name: "Otra persona", photo: null } } }));
  await mockHistory(page, "**/api/conversations/c1/messages*", () => 180, (n) => ({
    id: String(n), conversationId: "c1", senderId: "otra", kind: "text", body: `Mensaje ${n}`, photo: null, expiring: false,
    createdAt: at(n), readAt: at(n), reactions: [], replyTo: null,
  }), (query) => (query.has("before") ? Number(query.get("beforeId")) : null));
  await page.goto("/mensajes/c1");
  await expect(page.getByText("Mensaje 179", { exact: true })).toBeInViewport();
  await page.getByRole("button", { name: "Ver mensajes anteriores" }).click();
  const text = page.getByText("Mensaje 90", { exact: true });
  await text.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(100);
  const before = await isShown(page, "Mensaje 90");
  await page.locator(`header a[href="/perfil/${user.id}"]`).click();
  await expect(page).toHaveURL(/\/perfil\//);
  await page.goBack();
  await expect.poll(() => isShown(page, "Mensaje 90").then((top) => Math.abs(top - before))).toBeLessThanOrEqual(2);
});

test("Volver a los detalles del grupo recupera la lista de integrantes y el scroll", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await signIn(page, await createAccount(baseURL!, "Detalles Vuelta"));
  const { user } = await (await page.request.get("/api/me")).json();
  const created = await page.request.post("/api/groups", { headers: { Origin: baseURL! }, data: { name: uniqueName("Integrantes") } });
  const { id } = await created.json();
  await page.route(`**/api/groups/${id}/members*`, async (route) => {
    const offset = Number(new URL(route.request().url()).searchParams.get("offset") ?? 0);
    await route.fulfill({ json: {
      members: Array.from({ length: 25 }, (_, i) => ({ id: offset + i === 60 ? user.id : `p${offset + i}`, name: `Persona ${offset + i}`, photo: null, role: "member", joinedAt: at(0) })),
      nextOffset: offset < 75 ? offset + 25 : null,
    } });
  });
  await page.goto(`/grupos/${id}/info`);
  const more = page.getByRole("button", { name: /Ver más/ });
  await more.click();
  await expect(page.getByText("Persona 49", { exact: true })).toBeAttached();
  await more.click();
  const person = page.getByText("Persona 60", { exact: true });
  await person.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(100);
  const top = await page.locator(".page").evaluate((el) => el.scrollTop);
  expect(top).toBeGreaterThan(500);
  await person.click();
  await expect(page).toHaveURL(/\/perfil\//);
  await page.goBack();
  await expect(person).toBeInViewport();
  await expect.poll(() => page.locator(".page").evaluate((el) => el.scrollTop).then((now) => Math.abs(now - top))).toBeLessThanOrEqual(2);
});
