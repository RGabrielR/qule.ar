import { expect, request, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { createAccount, signIn } from "./fixtures";

test.use({ serviceWorkers: "block" });

const STORY_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAACgAAAAyCAIAAACh0Q7HAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAUklEQVRYhe3YwQkAMAhD0e6TYTJ/tukYPfSBd0HUT/5Z86SOxjXqWa44p3og8zIDEoXFwGJhcbAYWCwsDhalxQjmpSJGvoRuKsE2SjEk6j7B4gWU11kHi0SeIwAAAABJRU5ErkJggg==", "base64");
const BLUE_STORY_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAACgAAAAyCAIAAACh0Q7HAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAUklEQVRYhe3YwQkAMAhD0Y6TmTJnBuwYPfSBd0HUT/5J96SOxjXqWK45p3og8TIHEoXFwWJhMbA4WCwsBhalxQnmpSJCvoxuKsEWSnEkaj7B4gU6tnZoypFIGwAAAABJRU5ErkJggg==", "base64");

/** Una cámara de mentira: un canvas rojo que entrega un video en vivo, como el de un celular. */
function fakeCamera() {
  navigator.mediaDevices.getUserMedia = async (constraints) => {
    if (!constraints?.video || constraints.audio) throw new Error("La prueba solo genera video");
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#d94f2b";
    context.fillRect(0, 0, canvas.width, canvas.height);
    const stream = canvas.captureStream(8);
    const track = stream.getVideoTracks()[0];
    const stop = track.stop.bind(track);
    track.stop = () => {
      document.documentElement.dataset.cameraStopped = "1";
      stop();
    };
    return stream;
  };
}

async function swipeLeft(page: import("@playwright/test").Page) {
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 300, y: 160 }] });
  await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 200, y: 160 }] });
  await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 90, y: 160 }] });
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function touchSwipe(
  page: import("@playwright/test").Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
) {
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
  for (let i = 1; i <= 10; i++) {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: from.x + ((to.x - from.x) * i) / 10, y: from.y + ((to.y - from.y) * i) / 10 }],
    });
    await page.waitForTimeout(16);
  }
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

test("Historias está entre Grupos y Mensajes, y el swipe desde Gente abre la cámara", async ({ page, baseURL }) => {
  await page.addInitScript(fakeCamera);
  const account = await createAccount(baseURL!, "Cámara Orden");
  await signIn(page, account);

  const labels = await page.locator(".tabbar__item").evaluateAll((items) => items.map((item) => item.querySelector("span")?.textContent));
  expect(labels).toEqual(["Gente", "Grupos", "Historias", "Mensajes", "Yo"]);
  await expect(page.getByRole("link", { name: "Historias", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);

  await expect(page).toHaveURL(/\/cerca/);
  // Esperar a que Gente termine de cargar: si el esqueleto desaparece a mitad del gesto, el toque se corta.
  await expect(page.locator(".nearby-page ul.grid, .nearby-page .empty").first()).toBeVisible();
  await touchSwipe(page, { x: 90, y: 160 }, { x: 300, y: 160 });
  await expect(page).toHaveURL(/\/historias\/nueva$/);
  await expect(page.getByRole("heading", { name: "Nueva historia" })).toBeVisible();
  await expect(page.locator(".tabbar")).toBeVisible();
  await expect(page.getByRole("button", { name: "Cerrar la cámara" })).toBeVisible();

  // Hacia la izquierda sigue la navegación normal: Gente -> Grupos.
  await page.getByRole("link", { name: "Gente", exact: true }).click();
  await expect(page).toHaveURL(/\/cerca$/);
  await expect(page.locator(".nearby-page ul.grid, .nearby-page .empty").first()).toBeVisible();
  await swipeLeft(page);
  await expect(page).toHaveURL(/\/grupos$/);
});

test("Historias vacía deja la barra de abajo para volver y usa su appbar con cámara y personas", async ({ page, baseURL }) => {
  const account = await createAccount(baseURL!, "Appbar Historias");
  await signIn(page, account);
  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page).toHaveURL(/\/historias$/);
  await expect(page.getByText("Todavía no hay historias.")).toBeVisible();
  await expect(page.locator(".tabbar")).toBeVisible();

  const appbar = page.locator(".stories-appbar");
  await expect(appbar).toBeVisible();
  await expect(appbar.getByRole("heading", { name: "Historias" })).toBeVisible();
  const newStory = appbar.getByRole("button", { name: "Nueva historia" });
  const people = appbar.getByRole("button", { name: "Personas" });
  await expect(newStory).toBeVisible();
  await expect(people).toBeVisible();
  for (const box of [await newStory.boundingBox(), await people.boundingBox()]) {
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);

  await people.click();
  const sheet = page.getByRole("dialog", { name: "Personas" });
  await expect(sheet).toBeVisible();
  await expect(people).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(people).toBeVisible();
  await expect(people).toBeFocused();

  await newStory.click();
  await expect(page).toHaveURL(/\/historias\/nueva$/);
  await expect(page.locator(".tabbar")).toBeVisible();

  // Con la app instalada en iPhone no hay Atrás: la barra es la forma de salir.
  await page.locator(".tabbar").getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByText("Todavía no hay historias.")).toBeVisible();
  await page.locator(".tabbar").getByRole("link", { name: /^Gente/ }).click();
  await expect(page).toHaveURL(/\/cerca$/);
});

test("si Historias no carga, la barra de abajo queda para volver", async ({ page, baseURL }) => {
  const account = await createAccount(baseURL!, "Sin Historias");
  await signIn(page, account);
  await page.route("**/api/stories", (route) => route.fulfill({ status: 500, json: { error: "No pudimos cargar las historias. Probá de nuevo." } }));
  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByRole("button", { name: "Reintentar" })).toBeVisible();
  await expect(page.locator(".tabbar")).toBeVisible();
});

test("saca una foto, la repite, publica y la puede borrar del visor", async ({ page, baseURL }) => {
  await page.addInitScript(fakeCamera);
  const account = await createAccount(baseURL!, "Cámara Historia");
  await signIn(page, account);
  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByText("Todavía no hay historias.")).toBeVisible();
  await page.getByRole("button", { name: "Nueva historia", exact: true }).click();

  const shutter = page.getByRole("button", { name: "Sacar la foto" });
  await expect(shutter).toBeVisible();
  await expect.poll(() => page.locator(".story-camera__video").evaluate((video: HTMLVideoElement) => video.videoWidth)).toBeGreaterThan(0);
  await shutter.click();
  await expect(page.getByAltText("Vista previa de tu historia")).toBeVisible();

  // Repetir vuelve a prender la cámara y no publica nada todavía.
  await page.getByRole("button", { name: "Repetir" }).click();
  await expect(shutter).toBeVisible();
  await expect(page.getByAltText("Vista previa de tu historia")).toHaveCount(0);
  await expect.poll(() => page.locator(".story-camera__video").evaluate((video: HTMLVideoElement) => video.videoWidth)).toBeGreaterThan(0);
  await shutter.click();

  // El primer intento falla y el reintento conserva la misma clave: no se publica dos veces.
  const keys: string[] = [];
  await page.route("**/api/stories", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    keys.push(route.request().headers()["idempotency-key"]);
    if (keys.length === 1) return route.fulfill({ status: 503, json: { error: "Probá de nuevo." } });
    return route.continue();
  });
  await page.getByRole("button", { name: "Publicar", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Probá de nuevo.");
  await page.getByRole("button", { name: "Publicar", exact: true }).click();

  await expect(page).toHaveURL(/\/historias$/);
  await expect(page.getByRole("region", { name: "Historias" })).toBeVisible();
  await expect(page.locator(".tabbar")).toBeHidden();
  await expect(page.locator(".story-pager .stories-appbar")).toBeVisible();
  await page.getByRole("button", { name: "Personas", exact: true }).click();
  await page.locator(".story-person").filter({ hasText: "Tu historia" }).click();
  await expect(page.getByRole("heading", { name: "Tu historia" })).toBeVisible();
  await expect(page.locator(".story-pager__bar")).toHaveCount(1);
  await expect(page.locator(".story-pager__bar-fill")).toHaveCSS("animation-duration", "10s");
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[0]).toBe(keys[1]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);

  // El borrado usa un diálogo propio, no el confirm() del navegador.
  let nativeDialog = false;
  page.on("dialog", (dialog) => { nativeDialog = true; void dialog.dismiss(); });
  await page.getByRole("button", { name: "Borrar esta historia" }).click();
  const deleteDialog = page.getByRole("dialog", { name: "¿Borrar la foto 1 de 1 de tu historia?" });
  await expect(deleteDialog).toBeVisible();
  await expect(deleteDialog.getByText("No se puede deshacer.")).toBeVisible();
  await deleteDialog.getByRole("button", { name: "Borrar", exact: true }).click();
  await expect(page.getByRole("region", { name: "Historias" })).toHaveCount(0);
  await expect(page.getByText("Todavía no hay historias.")).toBeVisible();
  expect(nativeDialog).toBe(false);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
});

test("se puede reportar la historia de otra persona desde el visor", async ({ page, baseURL }) => {
  const author = await createAccount(baseURL!, "Historia Reportada");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAACgAAAAyCAIAAACh0Q7HAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAUklEQVRYhe3YwQkAMAhD0e6TYTJ/tukYPfSBd0HUT/5Z86SOxjXqWa44p3og8zIDEoXFwGJhcbAYWCwsDhalxQjmpSJGvoRuKsE2SjEk6j7B4gWU11kHi0SeIwAAAABJRU5ErkJggg==", "base64");
  const authorApi = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  try {
    expect(await authorApi.post("/api/auth/sign-in/email", { data: { email: author.email, password: author.password } })).toBeOK();
    const published = await authorApi.post("/api/stories", {
      multipart: { file: { name: "historia.png", mimeType: "image/png", buffer: png } },
    });
    expect(published).toBeOK();
    await waitUntilChecked(authorApi);
  } finally {
    await authorApi.dispose();
  }

  const reporter = await createAccount(baseURL!, "Quien Reporta");
  await signIn(page, reporter);
  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByRole("region", { name: "Historias" })).toBeVisible();
  await page.getByRole("button", { name: "Personas", exact: true }).click();
  await page.locator(".story-person").filter({ hasText: author.name }).click();
  await expect(page.getByRole("heading", { name: author.name })).toBeVisible();
  await page.getByRole("button", { name: "Reportar esta historia" }).click();
  await expect(page.getByRole("heading", { name: `Reportar una historia de ${author.name}` })).toBeVisible();
  await page.getByRole("button", { name: "Molesta o insiste", exact: true }).click();
  await page.getByLabel("Contanos qué pasó").fill("Contexto sintético para probar el reporte de una historia. ".repeat(3));
  await page.getByRole("button", { name: "Reportar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Gracias por avisar" })).toBeVisible();
});

test("cada foto tiene su barra y avanza sola a los 10 segundos", async ({ page, baseURL }) => {
  const author = await createAccount(baseURL!, "Historia Doble");
  const authorApi = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  try {
    expect(await authorApi.post("/api/auth/sign-in/email", { data: { email: author.email, password: author.password } })).toBeOK();
    for (let i = 0; i < 2; i++) {
      const published = await authorApi.post("/api/stories", {
        multipart: { file: { name: `historia-${i}.png`, mimeType: "image/png", buffer: BLUE_STORY_PNG } },
      });
      expect(published).toBeOK();
    }
    await waitUntilChecked(authorApi);
  } finally {
    await authorApi.dispose();
  }

  const viewer = await createAccount(baseURL!, "Quien Mira");
  await signIn(page, viewer);
  type FeedPerson = { id: string; name: string; stories: unknown[] };
  const feed = await page.evaluate(() => fetch("/api/stories").then((r) => r.json())) as { people: FeedPerson[] };
  const authorPerson = feed.people.find((person) => person.name === author.name);
  expect(authorPerson?.stories.length).toBe(2);
  await page.route((url) => url.pathname === "/api/stories", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    return route.fulfill({ json: { people: [authorPerson], nextCursor: null } });
  });
  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByRole("region", { name: "Historias" })).toBeVisible();
  await page.getByRole("button", { name: "Personas", exact: true }).click();
  await page.locator(".story-person").filter({ hasText: author.name }).click();

  await expect(page.getByRole("heading", { name: author.name })).toBeVisible();
  await expect(page.locator(".story-pager__bar")).toHaveCount(2);
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 2");
  await expect(page.locator(".story-pager__bar--done")).toHaveCount(0);

  // Las fotos de una misma persona se pasan tocando los costados; el encabezado no se esconde.
  const track = page.locator('.story-pager__person[data-active="true"] .story-pager__track');
  const currentStory = () => track.evaluate((el) => Array.from(el.children).findIndex((child) => child.getAttribute("data-active") === "true"));
  await page.mouse.click(330, 300);
  await expect(page.locator(".story-pager__meta")).toContainText("2 de 2");
  await expect.poll(currentStory).toBe(1);
  await expect(page.locator(".story-pager__chrome")).toBeVisible();
  await page.mouse.click(40, 300);
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 2");
  await expect.poll(currentStory).toBe(0);
  await expect(page.locator(".story-pager__chrome")).toBeVisible();

  // Al terminar la última foto vuelve a la primera, sin pantalla final.
  await page.locator(".story-pager").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 2");
  await expect(page.getByText("Eso es todo por ahora")).toHaveCount(0);
  await page.keyboard.press("ArrowUp");
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 2");
  await page.mouse.click(40, 300);
  await expect(page.locator(".story-pager__meta")).toContainText("2 de 2");
  await page.mouse.click(330, 300);
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 2");

  // Al volver a la primera, la barra reinicia y avanza sola a los 10 segundos.
  await expect(page.locator(".story-pager__meta")).toContainText("2 de 2", { timeout: 12_000 });
  await expect(page.locator(".story-pager__bar--done")).toHaveCount(1);
  await expect(page.locator(".story-pager__bar-fill")).toHaveCount(1);
});

test("el swipe horizontal cambia de pestaña y el vertical de persona", async ({ page, baseURL }) => {
  const first = await createAccount(baseURL!, "Autora Horizontal");
  const second = await createAccount(baseURL!, "Autor Vertical");
  for (const [account, name] of [[first, "a1"], [second, "b1"], [first, "a2"]] as const) {
    const api = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
    try {
      expect(await api.post("/api/auth/sign-in/email", { data: { email: account.email, password: account.password } })).toBeOK();
      expect(await api.post("/api/stories", {
        multipart: { file: { name: `${name}.png`, mimeType: "image/png", buffer: BLUE_STORY_PNG } },
      })).toBeOK();
      await waitUntilChecked(api);
    } finally {
      await api.dispose();
    }
  }

  const viewer = await createAccount(baseURL!, "Quien Mira Gestos");
  await signIn(page, viewer);
  type FeedPerson = { id: string; name: string; stories: unknown[] };
  const feed = await page.evaluate(() => fetch("/api/stories").then((r) => r.json())) as { people: FeedPerson[] };
  const firstPerson = feed.people.find((person) => person.name === first.name);
  const secondPerson = feed.people.find((person) => person.name === second.name);
  expect(firstPerson?.stories.length).toBe(2);
  expect(secondPerson?.stories.length).toBe(1);
  await page.route((url) => url.pathname === "/api/stories", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    return route.fulfill({ json: { people: [firstPerson, secondPerson], nextCursor: null } });
  });
  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByRole("region", { name: "Historias" })).toBeVisible();
  await page.getByRole("button", { name: "Personas", exact: true }).click();
  await page.locator(".story-person").filter({ hasText: first.name }).click();
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 2");

  // El swipe horizontal dentro del visor cambia de pestaña, no de foto.
  await touchSwipe(page, { x: 320, y: 400 }, { x: 70, y: 400 });
  await expect(page).toHaveURL(/\/mensajes$/, { timeout: 5000 });

  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByRole("region", { name: "Historias" })).toBeVisible();
  await page.getByRole("button", { name: "Personas", exact: true }).click();
  await page.locator(".story-person").filter({ hasText: first.name }).click();
  await expect(page.getByRole("dialog", { name: "Personas" })).toHaveCount(0);
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 2");

  // El gesto vertical cambia de persona y el encabezado sigue visible.
  await touchSwipe(page, { x: 187, y: 620 }, { x: 187, y: 180 });
  await expect(page.getByRole("heading", { name: second.name })).toBeVisible({ timeout: 5000 });
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 1");
  await expect(page.locator(".story-pager__chrome")).toBeVisible();

  // También se puede volver a la persona anterior deslizando hacia abajo (el visor no dispara "tirar para actualizar").
  await touchSwipe(page, { x: 187, y: 180 }, { x: 187, y: 620 });
  await expect(page.getByRole("heading", { name: first.name })).toBeVisible({ timeout: 5000 });
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 2");

  // En los bordes el swipe vertical da la vuelta: de la última a la primera y de la primera a la última.
  await touchSwipe(page, { x: 187, y: 620 }, { x: 187, y: 180 });
  await expect(page.getByRole("heading", { name: second.name })).toBeVisible({ timeout: 5000 });
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 1");
  await touchSwipe(page, { x: 187, y: 620 }, { x: 187, y: 180 });
  await expect(page.getByRole("heading", { name: first.name })).toBeVisible({ timeout: 5000 });
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 2");
  await touchSwipe(page, { x: 187, y: 180 }, { x: 187, y: 620 });
  await expect(page.getByRole("heading", { name: second.name })).toBeVisible({ timeout: 5000 });
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 1");
  await touchSwipe(page, { x: 187, y: 180 }, { x: 187, y: 620 });
  await expect(page.getByRole("heading", { name: first.name })).toBeVisible({ timeout: 5000 });
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 2");
});

test("sin permiso de cámara se puede elegir una foto del dispositivo", async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("Sin permiso", "NotAllowedError");
    };
  });
  const account = await createAccount(baseURL!, "Cámara Archivo");
  await signIn(page, account);
  await page.goto("/historias/nueva");

  await expect(page.getByText("No nos diste permiso para usar la cámara. Podés elegir una foto de tu dispositivo.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Elegir una foto" })).toBeVisible();

  // Un PNG chico alcanza para probar el camino de archivo: el servidor lo recodifica igual.
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAACgAAAAyCAIAAACh0Q7HAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAUklEQVRYhe3YwQkAMAhD0e6TYTJ/tukYPfSBd0HUT/5Z86SOxjXqWa44p3og8zIDEoXFwGJhcbAYWCwsDhalxQjmpSJGvoRuKsE2SjEk6j7B4gWU11kHi0SeIwAAAABJRU5ErkJggg==", "base64");
  await page.locator('input[type="file"]').setInputFiles({ name: "historia.png", mimeType: "image/png", buffer: png });
  await expect(page.getByAltText("Vista previa de tu historia")).toBeVisible();
  // En compu la cámara usa el mismo marco 9:16 centrado, sin video full-bleed ni scroll horizontal.
  await page.setViewportSize({ width: 1440, height: 900 });
  const desktopCamera = await page.evaluate(() => {
    const pageBox = document.querySelector(".story-camera")!.getBoundingClientRect();
    const frame = document.querySelector(".story-camera__stage .story-frame")!.getBoundingClientRect();
    return {
      pageWidth: pageBox.width,
      frameWidth: frame.width,
      frameRatio: frame.width / frame.height,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  });
  expect(desktopCamera.frameRatio).toBeCloseTo(9 / 16, 2);
  expect(desktopCamera.frameWidth).toBeLessThan(desktopCamera.pageWidth / 2);
  expect(desktopCamera.scrollWidth).toBe(desktopCamera.innerWidth);
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.getByAltText("Vista previa de tu historia")).toBeVisible();

  await page.getByRole("button", { name: "Publicar", exact: true }).click();
  await expect(page).toHaveURL(/\/historias$/);
  await expect(page.getByRole("region", { name: "Historias" })).toBeVisible();
  await expect(page.locator(".tabbar")).toBeHidden();
  await page.getByRole("button", { name: "Personas", exact: true }).click();
  await page.locator(".story-person").filter({ hasText: "Tu historia" }).click();
  await expect(page.getByRole("heading", { name: "Tu historia" })).toBeVisible();
});


/** Contexto de API con la sesión iniciada de una cuenta. */
async function storyApi(baseURL: string, account: Awaited<ReturnType<typeof createAccount>>) {
  const api = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL } });
  expect(await api.post("/api/auth/sign-in/email", { data: { email: account.email, password: account.password } })).toBeOK();
  return api;
}

async function publishStory(
  api: Awaited<ReturnType<typeof request.newContext>>,
  buffer: Buffer,
  options: { name?: string; ai?: "generated" } = {},
) {
  const multipart: Record<string, string | { name: string; mimeType: string; buffer: Buffer }> = {
    file: { name: options.name ?? "historia.png", mimeType: "image/png", buffer },
  };
  if (options.ai) multipart.ai = options.ai;
  const res = await api.post("/api/stories", { multipart });
  expect(res).toBeOK();
  await waitUntilChecked(api);
  return res.json();
}

/** Las demás personas ven una historia recién cuando la revisó el detector (en las pruebas, uno de mentira). */
async function waitUntilChecked(api: Awaited<ReturnType<typeof request.newContext>>) {
  await expect.poll(async () => {
    const { stories } = await (await api.get("/api/stories/mine")).json() as { stories: { checking?: true }[] };
    return stories.length ? stories.some((story) => story.checking) : undefined;
  }, { intervals: [100, 250], timeout: 15_000 }).toBe(false);
}

/** Borra las historias propias de una cuenta para no acumular autoras entre pruebas. */
async function deleteAllStories(baseURL: string, account: Awaited<ReturnType<typeof createAccount>>) {
  const api = await storyApi(baseURL, account);
  try {
    const res = await api.get("/api/stories");
    if (!res.ok()) return;
    const feed = await res.json() as { people: { mine?: true; stories: { id: string }[] }[] };
    const own = feed.people.find((person) => person.mine);
    for (const story of own?.stories ?? []) await api.delete(`/api/stories/${story.id}`);
  } finally {
    await api.dispose();
  }
}

async function solidPng(width: number, height: number, color = "#4f7cac") {
  return sharp({ create: { width, height, channels: 3, background: color } }).png().toBuffer();
}

function activeSlideMetrics() {
  const slide = document.querySelector('.story-pager__person[data-active="true"] .story-pager__slide:not([inert])');
  const frame = slide?.querySelector<HTMLElement>(".story-frame");
  const img = slide?.querySelector<HTMLImageElement>(".story-pager__photo");
  if (!slide || !frame || !img) return null;
  const f = frame.getBoundingClientRect();
  const r = img.getBoundingClientRect();
  return {
    viewport: [window.innerWidth, window.innerHeight],
    scrollWidth: document.documentElement.scrollWidth,
    frame: { left: f.left, top: f.top, right: f.right, bottom: f.bottom, width: f.width, height: f.height },
    img: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height },
    fit: getComputedStyle(img).objectFit,
    natural: [img.naturalWidth, img.naturalHeight],
  };
}

/** Elige a una persona en la hoja Personas (celu) o en el riel (compu). */
async function pickPerson(page: import("@playwright/test").Page, label: string) {
  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    const rail = page.locator(".story-pager__rail");
    await expect(rail).toBeVisible();
    await rail.locator(".story-rail-person").filter({ hasText: label }).click();
  } else {
    await page.getByRole("button", { name: "Personas", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Personas" });
    await sheet.locator(".story-person").filter({ hasText: label }).click();
    await expect(sheet).toHaveCount(0);
  }
}

test("las fotos 9:16, 1:1, 16:9, 4:3 y chicas entran completas en el marco 9:16 a 375, 1024 y 1440", async ({ page, baseURL }) => {
  const author = await createAccount(baseURL!, "Autora Proporciones");
  const authorApi = await storyApi(baseURL!, author);
  const sizes: [number, number][] = [[720, 1280], [800, 800], [1280, 720], [960, 720], [40, 50]];
  try {
    for (const [i, [w, h]] of sizes.entries()) {
      await publishStory(authorApi, await solidPng(w, h), { name: `proporcion-${i}.png` });
    }
  } finally {
    await authorApi.dispose();
  }

  const viewer = await createAccount(baseURL!, "Quien Mira Proporciones");
  await signIn(page, viewer);
  await page.getByRole("link", { name: "Historias", exact: true }).click();
  const pager = page.getByRole("region", { name: "Historias", exact: true });
  await expect(pager).toBeVisible();
  await pickPerson(page, author.name);
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 5");
  await expect(page.locator(".story-pager__bar-fill")).toBeVisible();

  // Pausa manual para recorrer las fotos sin que el autoplay las pase mientras medimos.
  await page.locator(".story-pager").focus();
  await page.keyboard.press(" ");
  await expect(page.getByRole("button", { name: "Reanudar historias" })).toHaveAttribute("aria-pressed", "true");

  const expectedAspects = [9 / 16, 1, 16 / 9, 4 / 3, 40 / 50];
  const seen = new Set<number>();

  for (const viewport of [{ width: 375, height: 812 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport);
    await pickPerson(page, author.name);
    await expect(page.locator(".story-pager__meta")).toContainText("1 de 5");
    await expect.poll(() => page.locator(".story-pager__person[data-active=\"true\"] .story-pager__slide:not([inert]) .story-pager__photo").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

    for (let i = 0; i < sizes.length; i += 1) {
      await expect(page.locator(".story-pager__meta")).toContainText(`${i + 1} de 5`);
      await expect.poll(() => page.locator('.story-pager__person[data-active="true"] .story-pager__slide:not([inert]) .story-pager__photo').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
      const metrics = await page.evaluate(activeSlideMetrics);
      expect(metrics).not.toBeNull();
      expect(metrics!.scrollWidth).toBe(viewport.width);
      expect(metrics!.frame.width / metrics!.frame.height).toBeCloseTo(9 / 16, 2);
      expect(metrics!.frame.left).toBeGreaterThanOrEqual(-1);
      expect(metrics!.frame.top).toBeGreaterThanOrEqual(-1);
      expect(metrics!.frame.right).toBeLessThanOrEqual(viewport.width + 1);
      expect(metrics!.frame.bottom).toBeLessThanOrEqual(viewport.height + 1);
      // La imagen ocupa el marco con object-fit: contain (no se recorta y las chicas se agrandan hasta entrar).
      expect(metrics!.fit).toBe("contain");
      expect(metrics!.img.width).toBeCloseTo(metrics!.frame.width, 1);
      expect(metrics!.img.height).toBeCloseTo(metrics!.frame.height, 1);
      expect(metrics!.img.left).toBeGreaterThanOrEqual(metrics!.frame.left - 1);
      expect(metrics!.img.top).toBeGreaterThanOrEqual(metrics!.frame.top - 1);
      expect(metrics!.img.right).toBeLessThanOrEqual(metrics!.frame.right + 1);
      expect(metrics!.img.bottom).toBeLessThanOrEqual(metrics!.frame.bottom + 1);
      const aspect = metrics!.natural[0] / metrics!.natural[1];
      const matched = expectedAspects.findIndex((candidate) => Math.abs(candidate - aspect) < 0.03);
      expect(matched).toBeGreaterThanOrEqual(0);
      seen.add(matched);
      if (i < sizes.length - 1) {
        await page.keyboard.press("ArrowRight");
        await page.waitForTimeout(50);
      }
    }

    if (viewport.width >= 1024) {
      await expect(page.locator(".story-pager__rail")).toBeVisible();
      await expect(page.locator(".story-rail-person").filter({ hasText: author.name })).toHaveAttribute("aria-current", "true");
      await expect(page.locator(".story-pager__rail").getByRole("button").filter({ hasText: author.name })).toHaveCount(1);
      await expect(page.locator(".stories-appbar").getByRole("button", { name: "Personas", exact: true })).toHaveCount(1);
      await expect(page.locator(".story-pager__shell")).toHaveCSS("overflow", "hidden");
    }
  }
  expect(seen.size).toBe(5);
});

test("cada foto completa se pide una sola vez y no hay imagen de fondo duplicada", async ({ page, baseURL }) => {
  const author = await createAccount(baseURL!, "Autora Una Request");
  const authorApi = await storyApi(baseURL!, author);
  try {
    await publishStory(authorApi, await solidPng(720, 1280, "#4f7cac"));
  } finally {
    await authorApi.dispose();
  }
  const viewer = await createAccount(baseURL!, "Quien Mira Requests");
  await signIn(page, viewer);
  const feed = await page.evaluate(() => fetch("/api/stories").then((r) => r.json())) as { people: { name: string; stories: { url: string }[] }[] };
  const authorPerson = feed.people.find((person) => person.name === author.name)!;
  const storyPath = new URL(authorPerson.stories[0].url, baseURL).pathname;
  const photoRequests: string[] = [];
  const thumbRequests: string[] = [];
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (url.pathname !== storyPath) return;
    if (url.searchParams.get("s") === "thumb") thumbRequests.push(req.url());
    else photoRequests.push(req.url());
  });
  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByRole("region", { name: "Historias", exact: true })).toBeVisible();
  await pickPerson(page, author.name);
  await expect.poll(() => page.locator('.story-pager__person[data-active="true"] .story-pager__slide:not([inert]) .story-pager__photo').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  expect(photoRequests).toHaveLength(1);
  expect(thumbRequests).toHaveLength(0);
  await expect(page.locator(".story-pager__bg")).toHaveCount(0);
  await expect(page.locator('.story-pager__person[data-active="true"] .story-pager__slide:not([inert]) img')).toHaveCount(1);
});

test("la cámara en vivo, la captura y el visor comparten el recorte 9:16", async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 480;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#ff0000";
      context.fillRect(0, 0, 170, 480);
      context.fillStyle = "#0000ff";
      context.fillRect(170, 0, 300, 480);
      context.fillStyle = "#00ff00";
      context.fillRect(470, 0, 170, 480);
      return canvas.captureStream(8);
    };
  });
  const account = await createAccount(baseURL!, "Cámara WYSIWYG");
  await signIn(page, account);
  await page.goto("/historias/nueva");
  await expect.poll(() => page.locator(".story-camera__video").evaluate((video: HTMLVideoElement) => video.videoWidth)).toBe(640);

  const liveFrame = await page.evaluate(() => {
    const frame = document.querySelector(".story-camera__stage .story-frame")!.getBoundingClientRect();
    const video = document.querySelector<HTMLVideoElement>(".story-camera__video")!;
    const v = video.getBoundingClientRect();
    return { fw: frame.width, fh: frame.height, vw: v.width, vh: v.height, fit: getComputedStyle(video).objectFit };
  });
  expect(liveFrame.fw / liveFrame.fh).toBeCloseTo(9 / 16, 2);
  expect(liveFrame.fit).toBe("cover");
  expect(liveFrame.vw).toBeCloseTo(liveFrame.fw, 1);
  expect(liveFrame.vh).toBeCloseTo(liveFrame.fh, 1);

  await page.getByRole("button", { name: "Sacar la foto" }).click();
  const preview = page.getByAltText("Vista previa de tu historia");
  await expect(preview).toBeVisible();
  await expect(page.getByText("Así se va a ver")).toBeVisible();
  await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  const draft = await page.evaluate(() => {
    const img = document.querySelector<HTMLImageElement>(".story-camera__preview")!;
    const frame = img.closest(".story-frame")!.getBoundingClientRect();
    const r = img.getBoundingClientRect();
    return {
      frameRatio: frame.width / frame.height,
      naturalRatio: img.naturalWidth / img.naturalHeight,
      fit: getComputedStyle(img).objectFit,
      covered: Math.abs(r.width - frame.width) < 1 && Math.abs(r.height - frame.height) < 1,
    };
  });
  expect(draft.frameRatio).toBeCloseTo(9 / 16, 2);
  expect(draft.naturalRatio).toBeCloseTo(9 / 16, 2);
  expect(draft.fit).toBe("contain");
  expect(draft.covered).toBe(true);

  // El centro del video era azul: el recorte 9:16 no se llevó las franjas roja ni verde.
  const previewColors = await page.evaluate(async () => {
    const img = document.querySelector<HTMLImageElement>(".story-camera__preview")!;
    if (!img.complete) await new Promise((resolve) => img.addEventListener("load", resolve, { once: true }));
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const c = canvas.getContext("2d")!;
    c.drawImage(img, 0, 0);
    const at = (x: number, y: number) => Array.from(c.getImageData(x, y, 1, 1).data);
    return [at(2, 2), at(canvas.width - 3, 2), at(2, canvas.height - 3), at(canvas.width - 3, canvas.height - 3)];
  });
  for (const [r, g, b] of previewColors) {
    expect(b).toBeGreaterThan(150);
    expect(r).toBeLessThan(80);
    expect(g).toBeLessThan(80);
  }

  await page.getByRole("button", { name: "Publicar", exact: true }).click();
  await expect(page).toHaveURL(/\/historias$/);
  const pager = page.getByRole("region", { name: "Historias", exact: true });
  await expect(pager).toBeVisible();
  await pickPerson(page, "Tu historia");
  await expect(page.getByRole("heading", { name: "Tu historia" })).toBeVisible();
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 1");
  await expect.poll(() => page.locator('.story-pager__person[data-active="true"] .story-pager__slide:not([inert]) .story-pager__photo').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  const published = await page.evaluate(activeSlideMetrics);
  expect(published).not.toBeNull();
  expect(published!.natural[0] / published!.natural[1]).toBeCloseTo(9 / 16, 2);
  expect(published!.frame.width / published!.frame.height).toBeCloseTo(9 / 16, 2);
  expect(published!.fit).toBe("contain");
  expect(published!.img.width).toBeCloseTo(published!.frame.width, 1);
  expect(published!.img.height).toBeCloseTo(published!.frame.height, 1);
  await expect(page.locator(".story-pager__chrome")).toBeVisible();
  await expect(page.locator(".tabbar")).toBeHidden();
});

test("el avance se pausa con el foco en Borrar y con la barra espaciadora", async ({ page, baseURL }) => {
  test.setTimeout(60_000);
  const account = await createAccount(baseURL!, "Autora Pausa");
  const api = await storyApi(baseURL!, account);
  try {
    for (let i = 0; i < 3; i += 1) await publishStory(api, await solidPng(720, 1280, "#b05a3c"), { name: `pausa-${i}.png` });
  } finally {
    await api.dispose();
  }
  await signIn(page, account);
  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByRole("region", { name: "Historias", exact: true })).toBeVisible();
  await pickPerson(page, "Tu historia");
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 3");
  const fill = page.locator(".story-pager__bar-fill");
  await expect(fill).toBeVisible();
  await expect(fill).toHaveCSS("animation-play-state", "running");

  // Foco en Borrar: la barra se pausa y a los 12 s Enter sigue confirmando la foto 1 de 3.
  await page.getByRole("button", { name: "Borrar esta historia" }).focus();
  await expect(fill).toHaveCSS("animation-play-state", "paused");
  await page.waitForTimeout(12_000);
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 3");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "¿Borrar la foto 1 de 3 de tu historia?" });
  await expect(dialog).toBeVisible();
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 3");
  await dialog.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".story-pager")).toBeFocused();
  await expect(fill).toHaveCSS("animation-play-state", "running");
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 3");

  // Barra espaciadora y botón de pausa/reanudar: la barra refleja el estado.
  const pauseButton = page.locator('.story-pager__actions button[aria-pressed]');
  await expect(pauseButton).toHaveAccessibleName("Pausar historias");
  await page.locator(".story-pager").focus();
  await page.keyboard.press(" ");
  await expect(pauseButton).toHaveAttribute("aria-pressed", "true");
  await expect(pauseButton).toHaveAccessibleName("Reanudar historias");
  await expect(fill).toHaveCSS("animation-play-state", "paused");
  await page.keyboard.press(" ");
  await expect(pauseButton).toHaveAttribute("aria-pressed", "false");
  await expect(pauseButton).toHaveAccessibleName("Pausar historias");
  await expect(fill).toHaveCSS("animation-play-state", "running");

  await pauseButton.click();
  await expect(pauseButton).toHaveAttribute("aria-pressed", "true");
  await expect(pauseButton).toHaveAccessibleName("Reanudar historias");
  await expect(fill).toHaveCSS("animation-play-state", "paused");
  await pauseButton.click();
  await expect(pauseButton).toHaveAttribute("aria-pressed", "false");
  await expect(pauseButton).toHaveAccessibleName("Pausar historias");
  await expect(fill).toHaveCSS("animation-play-state", "running");
});

test("cerrar Personas con Escape, X o tocando afuera vuelve al visor y reanuda la barra", async ({ page, baseURL }) => {
  const author = await createAccount(baseURL!, "Autora Cierre Personas");
  const authorApi = await storyApi(baseURL!, author);
  try {
    await publishStory(authorApi, await solidPng(720, 1280, "#4f7cac"), { name: "personas-1.png" });
    await publishStory(authorApi, await solidPng(720, 1280, "#5c9e7a"), { name: "personas-2.png" });
  } finally {
    await authorApi.dispose();
  }
  const viewer = await createAccount(baseURL!, "Quien Cierra Personas");
  await signIn(page, viewer);
  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByRole("region", { name: "Historias", exact: true })).toBeVisible();
  await pickPerson(page, author.name);
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 2");
  const fill = page.locator(".story-pager__bar-fill");
  await expect(fill).toHaveCSS("animation-play-state", "running");

  const personas = page.getByRole("button", { name: "Personas", exact: true });
  const sheet = () => page.getByRole("dialog", { name: "Personas" });
  async function expectBackInViewer() {
    await expect(sheet()).toHaveCount(0);
    await expect(page.locator(".story-pager")).toBeFocused();
    await expect(personas).toBeVisible();
    await expect(personas).not.toBeFocused();
    await expect(fill).toHaveCSS("animation-play-state", "running");
    await expect(page.locator(".story-pager__meta")).toContainText("1 de 2");
  }

  await personas.click();
  await expect(sheet()).toBeVisible();
  await expect(personas).toBeHidden();
  await expect(fill).toHaveCSS("animation-play-state", "paused");
  await page.keyboard.press("Escape");
  await expectBackInViewer();

  await personas.click();
  await expect(sheet()).toBeVisible();
  await expect(personas).toBeHidden();
  await sheet().getByRole("button", { name: "Cerrar personas" }).click();
  await expectBackInViewer();

  await personas.click();
  await expect(sheet()).toBeVisible();
  await expect(personas).toBeHidden();
  await page.mouse.click(8, 8);
  await expectBackInViewer();
  await deleteAllStories(baseURL!, author);
});

test("cerrar o enviar el reporte devuelve el foco al visor y reanuda la misma foto", async ({ page, baseURL }) => {
  const author = await createAccount(baseURL!, "Autora Cierre Reporte");
  const authorApi = await storyApi(baseURL!, author);
  try {
    await publishStory(authorApi, await solidPng(720, 1280, "#4f7cac"));
  } finally {
    await authorApi.dispose();
  }
  const viewer = await createAccount(baseURL!, "Quien Cierra Reporte");
  await signIn(page, viewer);
  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByRole("region", { name: "Historias", exact: true })).toBeVisible();
  await pickPerson(page, author.name);
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 1");
  const fill = page.locator(".story-pager__bar-fill");
  await expect(fill).toHaveCSS("animation-play-state", "running");

  const reportButton = page.getByRole("button", { name: "Reportar esta historia" });
  const dialog = page.locator("dialog.sheet-dialog");

  await reportButton.click();
  await expect(dialog).toBeVisible();
  await expect(fill).toHaveCSS("animation-play-state", "paused");
  await dialog.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".story-pager")).toBeFocused();
  await expect(reportButton).not.toBeFocused();
  await expect(fill).toHaveCSS("animation-play-state", "running");
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 1");

  await reportButton.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Molesta o insiste", exact: true }).click();
  await dialog.getByLabel("Contanos qué pasó").fill("Contexto sintético para probar que al cerrar el reporte la barra retoma en la misma foto. ".repeat(2));
  await dialog.getByRole("button", { name: "Reportar", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Gracias por avisar" })).toBeVisible();
  await dialog.getByRole("button", { name: "Listo", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".story-pager")).toBeFocused();
  await expect(fill).toHaveCSS("animation-play-state", "running");
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 1");
  await deleteAllStories(baseURL!, author);
});

test("cancelar el borrado o borrar con fotos restantes vuelve al visor y reanuda la barra", async ({ page, baseURL }) => {
  const account = await createAccount(baseURL!, "Autora Cierre Borrado");
  const api = await storyApi(baseURL!, account);
  try {
    await publishStory(api, await solidPng(720, 1280, "#2b7a78"), { name: "cierre-1.png" });
    await publishStory(api, await solidPng(720, 1280, "#3caea3"), { name: "cierre-2.png" });
  } finally {
    await api.dispose();
  }
  await signIn(page, account);
  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByRole("region", { name: "Historias", exact: true })).toBeVisible();
  await pickPerson(page, "Tu historia");
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 2");
  const fill = page.locator(".story-pager__bar-fill");
  await expect(fill).toHaveCSS("animation-play-state", "running");

  const deleteButton = page.getByRole("button", { name: "Borrar esta historia" });
  const dialog = page.getByRole("dialog", { name: "¿Borrar la foto 1 de 2 de tu historia?" });

  await deleteButton.click();
  await expect(dialog).toBeVisible();
  await expect(fill).toHaveCSS("animation-play-state", "paused");
  await dialog.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".story-pager")).toBeFocused();
  await expect(deleteButton).not.toBeFocused();
  await expect(fill).toHaveCSS("animation-play-state", "running");
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 2");

  // Al confirmar el borrado queda la otra foto: el foco vuelve al visor y la barra retoma.
  await deleteButton.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Borrar", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 1");
  await expect(page.locator(".story-pager")).toBeFocused();
  await expect(page.locator(".story-pager__bar-fill")).toHaveCSS("animation-play-state", "running");
  await deleteAllStories(baseURL!, account);
});

test("borrar una historia usa el diálogo propio, con contexto y reintento", async ({ page, baseURL }) => {
  const account = await createAccount(baseURL!, "Autora Borrado");
  const api = await storyApi(baseURL!, account);
  try {
    await publishStory(api, await solidPng(720, 1280, "#2b7a78"), { name: "borrar-1.png" });
    await publishStory(api, await solidPng(720, 1280, "#3caea3"), { name: "borrar-2.png" });
  } finally {
    await api.dispose();
  }
  await signIn(page, account);
  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByRole("region", { name: "Historias", exact: true })).toBeVisible();
  await pickPerson(page, "Tu historia");
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 2");

  let nativeDialog = false;
  page.on("dialog", (dialog) => { nativeDialog = true; void dialog.dismiss(); });
  let deletes = 0;
  await page.route((url) => /^\/api\/stories\/[^/]+$/.test(url.pathname), (route) => {
    if (route.request().method() !== "DELETE") return route.continue();
    deletes += 1;
    if (deletes === 1) return route.fulfill({ status: 503, json: { error: "No pudimos borrar. Probá de nuevo." } });
    return route.continue();
  });

  await page.getByRole("button", { name: "Borrar esta historia" }).click();
  const dialog = page.getByRole("dialog", { name: "¿Borrar la foto 1 de 2 de tu historia?" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("No se puede deshacer.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancelar" })).toBeFocused();
  for (let i = 0; i < 4; i += 1) {
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  await dialog.getByRole("button", { name: "Borrar", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Probá de nuevo.");
  await dialog.getByRole("button", { name: "Reintentar", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 1");
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
  expect(nativeDialog).toBe(false);

  // Borrar la última saca tu historia del visor y deja el foco en un lugar lógico (no en el body).
  await page.getByRole("button", { name: "Borrar esta historia" }).click();
  const last = page.getByRole("dialog", { name: "¿Borrar la foto 1 de 1 de tu historia?" });
  await expect(last).toBeVisible();
  await last.getByRole("button", { name: "Borrar", exact: true }).click();
  await expect(last).toHaveCount(0);
  const pager = page.getByRole("region", { name: "Historias", exact: true });
  if (await pager.count()) {
    // Si hay historias de otras personas, el visor sigue en la que quedó; si no, se cierra y aparece el estado vacío.
    await expect(page.locator(".story-pager__meta")).toBeVisible();
    await expect(page.locator(".story-pager__name")).toBeVisible();
  } else {
    await expect(page.getByText("Todavía no hay historias.")).toBeVisible();
  }
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
  expect(nativeDialog).toBe(false);
});

test("reportar una historia atrapa el foco, adapta el aviso urgente y devuelve el foco al cerrar", async ({ page, baseURL }) => {
  const author = await createAccount(baseURL!, "Historia Aviso");
  const authorApi = await storyApi(baseURL!, author);
  try {
    await publishStory(authorApi, await solidPng(720, 1280, "#6b4c9a"));
  } finally {
    await authorApi.dispose();
  }
  const viewer = await createAccount(baseURL!, "Quien Reporta Foco");
  await signIn(page, viewer);
  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByRole("region", { name: "Historias", exact: true })).toBeVisible();
  await pickPerson(page, author.name);
  const trigger = page.getByRole("button", { name: "Reportar esta historia" });
  await expect(trigger).toBeVisible();
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: `Reportar una historia de ${author.name}` });
  await expect(dialog).toBeVisible();

  const intimate = dialog.getByRole("button", { name: "Contenido íntimo de otra persona" });
  await expect(intimate).toHaveAttribute("aria-pressed", "false");
  const box = await intimate.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await intimate.click();
  await expect(intimate).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByText(/guardá una captura o no la borres de tu teléfono/)).toBeVisible();
  await expect(dialog.getByText(/no lo borres de tus chats/)).toHaveCount(0);

  for (let i = 0; i < 10; i += 1) {
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".story-pager")).toBeFocused();
  await expect(trigger).not.toBeFocused();
  await expect(page.locator(".story-pager__bar-fill")).toHaveCSS("animation-play-state", "running");
  await expect(page.locator(".tabbar")).toBeHidden();
});

test("Atrás cierra el visor, deja el índice y un segundo Atrás cambia de pestaña", async ({ page, baseURL }) => {
  const author = await createAccount(baseURL!, "Autora Atrás");
  const authorApi = await storyApi(baseURL!, author);
  try {
    await publishStory(authorApi, await solidPng(720, 1280, "#3f7cac"));
  } finally {
    await authorApi.dispose();
  }
  const viewer = await createAccount(baseURL!, "Quien Vuelve");
  await signIn(page, viewer);
  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByRole("region", { name: "Historias", exact: true })).toBeVisible();
  await expect(page.locator(".tabbar")).toBeHidden();
  await page.goBack();
  await expect(page).toHaveURL(/\/historias$/);
  await expect(page.getByRole("region", { name: "Historias", exact: true })).toHaveCount(0);
  await expect(page.locator(".story-row").filter({ hasText: author.name })).toHaveCount(1);
  // Con la foto abierta la barra se esconde; al volver a la lista, aparece.
  await expect(page.locator(".tabbar")).toBeVisible();
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
  await page.goBack();
  await expect(page).toHaveURL(/\/cerca$/);

  // Cerrar con la X también saca la entrada del visor: no queda un paso de más en el historial.
  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByRole("region", { name: "Historias", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Cerrar historias" }).click();
  await expect(page.getByRole("region", { name: "Historias", exact: true })).toHaveCount(0);
  await expect(page).toHaveURL(/\/historias$/);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
  await page.goBack();
  await expect(page).toHaveURL(/\/cerca$/);
});

test("con una sola historia, tocar los costados recorre en bucle sin taps muertos", async ({ page, baseURL }) => {
  const first = await createAccount(baseURL!, "Autora Simple Una");
  const second = await createAccount(baseURL!, "Autor Simple Dos");
  for (const [account, color] of [[first, "#5c8ab8"], [second, "#5c9e7a"]] as const) {
    const api = await storyApi(baseURL!, account);
    try {
      await publishStory(api, await solidPng(720, 1280, color));
    } finally {
      await api.dispose();
    }
  }
  const viewer = await createAccount(baseURL!, "Quien Mira Simples");
  await signIn(page, viewer);
  type FeedPerson = { id: string; name: string; stories: unknown[] };
  const feed = await page.evaluate(() => fetch("/api/stories").then((r) => r.json())) as { people: FeedPerson[] };
  const newestPerson = feed.people.find((person) => person.name === second.name);
  const otherPerson = feed.people.find((person) => person.name === first.name);
  expect(newestPerson?.stories.length).toBe(1);
  expect(otherPerson?.stories.length).toBe(1);
  await page.route((url) => url.pathname === "/api/stories", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    return route.fulfill({ json: { people: [newestPerson, otherPerson], nextCursor: null } });
  });
  await page.getByRole("link", { name: "Historias", exact: true }).click();
  const pager = page.getByRole("region", { name: "Historias", exact: true });
  await expect(pager).toBeVisible();
  await pickPerson(page, second.name);
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 1");
  const newest = second.name;
  const other = first.name;

  // Tocar el tercio derecho con una sola historia avanza a la siguiente persona.
  await page.mouse.click(330, 300);
  await expect(page.getByRole("heading", { name: other })).toBeVisible();
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 1");

  // Y desde la última persona vuelve a la primera, sin pantalla final.
  await page.mouse.click(330, 300);
  await expect(page.getByRole("heading", { name: newest })).toBeVisible();
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 1");
  await expect(page.getByText("Eso es todo por ahora")).toHaveCount(0);

  // El teclado vertical también da la vuelta en los bordes.
  await page.locator(".story-pager").focus();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("heading", { name: other })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("heading", { name: newest })).toBeVisible();

  // Tocar el tercio izquierdo vuelve a la persona anterior (la última del recorrido).
  await page.mouse.click(40, 300);
  await expect(page.getByRole("heading", { name: other })).toBeVisible();
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 1");

  // Desde la primera persona, el toque izquierdo da la vuelta a la última y reinicia la barra.
  const fill = page.locator(".story-pager__bar-fill");
  await expect(fill).toBeVisible();
  await page.waitForTimeout(400);
  const before = await fill.evaluate((el) => el.getAnimations()[0]?.currentTime ?? 0);
  expect(before).toBeGreaterThan(0);
  await page.mouse.click(40, 300);
  await expect(page.getByRole("heading", { name: newest })).toBeVisible();
  await page.waitForTimeout(80);
  const after = await page.locator(".story-pager__bar-fill").evaluate((el) => el.getAnimations()[0]?.currentTime ?? 0);
  expect(after).toBeLessThan(before);
});

test("al terminar con más páginas pide la siguiente, muestra el error, reintenta y salta a la historia nueva", async ({ page, baseURL }) => {
  const older = await createAccount(baseURL!, "Autora Más Vieja");
  const newer = await createAccount(baseURL!, "Autor Más Nuevo");
  for (const [account, color] of [[older, "#4f7cac"], [newer, "#5c9e7a"]] as const) {
    const api = await storyApi(baseURL!, account);
    try {
      await publishStory(api, await solidPng(720, 1280, color));
    } finally {
      await api.dispose();
    }
  }
  const viewer = await createAccount(baseURL!, "Quien Pide Más");
  await signIn(page, viewer);
  const feed = await page.evaluate(() => fetch("/api/stories").then((r) => r.json())) as { people: { id: string; name: string; stories: { id: string }[] }[] };
  const people = feed.people.filter((person) => person.stories.length > 0);
  expect(people.length).toBeGreaterThanOrEqual(2);
  const [first, second] = people;

  let attempts = 0;
  await page.route((url) => url.pathname === "/api/stories" && !url.searchParams.has("after"), (route) => {
    if (route.request().method() !== "GET") return route.continue();
    return route.fulfill({ json: { people: [first], nextCursor: "cursor-prueba" } });
  });
  await page.route((url) => url.pathname === "/api/stories" && url.searchParams.has("after"), async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    attempts += 1;
    if (attempts === 1) return route.fulfill({ status: 503, json: { error: "No pudimos cargar más historias. Probá de nuevo." } });
    await new Promise((resolve) => setTimeout(resolve, 400));
    return route.fulfill({ json: { people: [second], nextCursor: null } });
  });

  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByRole("region", { name: "Historias", exact: true })).toBeVisible();
  await page.locator(".story-pager").focus();
  await page.keyboard.press("End");
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 1");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".story-pager__more").getByRole("alert")).toHaveText("No pudimos cargar más historias. Probá de nuevo.");
  const more = page.locator(".story-pager__more");
  await expect(more.getByRole("button", { name: "Reintentar" })).toBeVisible();
  await expect(more.getByRole("button", { name: "Ir al inicio" })).toBeVisible();
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
  await more.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.locator(".story-pager__more").getByRole("status")).toHaveText("Cargando más historias…");
  await expect(page.getByRole("heading", { name: second.name })).toBeVisible();
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 1");
  expect(await page.locator(".story-pager__more").count()).toBe(0);
  expect(attempts).toBe(2);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
});

test("el chip Hecha con IA queda visible sin tapar por el chrome a 375 y 1440 en los dos temas", async ({ page, baseURL }) => {
  const author = await createAccount(baseURL!, "Autora con IA");
  const authorApi = await storyApi(baseURL!, author);
  try {
    await publishStory(authorApi, await solidPng(720, 1280, "#efe6d8"), { ai: "generated" });
  } finally {
    await authorApi.dispose();
  }
  const viewer = await createAccount(baseURL!, "Quien Mira IA");
  await signIn(page, viewer);
  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByRole("region", { name: "Historias", exact: true })).toBeVisible();
  await pickPerson(page, author.name);
  const chip = page.getByText("Hecha con IA");
  await expect(chip).toBeVisible();

  for (const theme of ["oscuro", "penumbra"]) {
    await page.evaluate((name) => {
      if (name === "oscuro") delete document.documentElement.dataset.theme;
      else document.documentElement.dataset.theme = name;
    }, theme);
    for (const viewport of [{ width: 375, height: 812 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(viewport);
      await page.waitForTimeout(100);
      const boxes = await page.evaluate(() => {
        const rect = (selector: string) => {
          const el = document.querySelector(selector)!;
          const r = el.getBoundingClientRect();
          return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
        };
        return {
          chip: rect('.story-pager__slide[data-active="true"] .ai-chip--story'),
          head: rect(".story-pager__head"),
          frame: rect('.story-pager__person[data-active="true"] .story-pager__slide:not([inert]) .story-frame'),
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
          scrollWidth: document.documentElement.scrollWidth,
        };
      });
      expect(boxes.chip.width).toBeGreaterThan(0);
      expect(boxes.chip.height).toBeGreaterThan(0);
      expect(boxes.chip.top).toBeGreaterThanOrEqual(boxes.head.bottom);
      expect(boxes.chip.bottom).toBeLessThanOrEqual(boxes.frame.bottom);
      expect(boxes.chip.left).toBeGreaterThanOrEqual(boxes.frame.left);
      expect(boxes.chip.right).toBeLessThanOrEqual(boxes.frame.right);
      expect(boxes.chip.top).toBeGreaterThanOrEqual(0);
      expect(boxes.chip.bottom).toBeLessThanOrEqual(boxes.innerHeight);
      expect(boxes.scrollWidth).toBe(boxes.innerWidth);
    }
  }
});

test("una historia vencida o rota se anuncia, esconde acciones y deja seguir", async ({ page, baseURL }) => {
  const author = await createAccount(baseURL!, "Autora Vencida");
  const authorApi = await storyApi(baseURL!, author);
  try {
    await publishStory(authorApi, await solidPng(720, 1280, "#7a5c9e"), { name: "vencida-1.png" });
    await publishStory(authorApi, await solidPng(720, 1280, "#5c9e7a"), { name: "vencida-2.png" });
  } finally {
    await authorApi.dispose();
  }
  const viewer = await createAccount(baseURL!, "Quien Ve Vencida");
  await signIn(page, viewer);
  const feed = await page.evaluate(() => fetch("/api/stories").then((r) => r.json())) as { people: { name: string; stories: { url: string }[] }[] };
  const authorFeed = feed.people.find((person) => person.name === author.name)!;
  const firstPath = new URL(authorFeed.stories[0].url, baseURL).pathname;
  await page.route((url) => url.pathname === firstPath, (route) => route.fulfill({ status: 404, json: { error: "No está" } }));

  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByRole("region", { name: "Historias", exact: true })).toBeVisible();
  await pickPerson(page, author.name);
  const gone = page.getByRole("status").filter({ hasText: "Esta historia ya no está" });
  await expect(gone).toBeVisible();
  await expect(page.getByRole("button", { name: "Reportar esta historia" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Borrar esta historia" })).toHaveCount(0);
  await expect(page.locator(".story-pager__bar-fill")).toHaveCSS("animation-duration", "2.5s");
  await page.getByRole("button", { name: "Siguiente" }).click();
  await expect(page.locator(".story-pager__meta")).toContainText("2 de 2");
  await expect(page.getByRole("button", { name: "Reportar esta historia" })).toBeVisible();
});

test("si el índice no puede cargar al entrar muestra Reintentar y se recupera", async ({ page, baseURL }) => {
  const author = await createAccount(baseURL!, "Autora Error Índice");
  const authorApi = await storyApi(baseURL!, author);
  try {
    await publishStory(authorApi, await solidPng(720, 1280, "#9e6b5c"));
  } finally {
    await authorApi.dispose();
  }
  const viewer = await createAccount(baseURL!, "Quien Reintenta Índice");
  await signIn(page, viewer);
  let loads = 0;
  await page.route((url) => url.pathname === "/api/stories" && !url.searchParams.has("after"), (route) => {
    if (route.request().method() !== "GET") return route.continue();
    loads += 1;
    if (loads === 1) return route.fulfill({ status: 503, json: { error: "No pudimos cargar las historias. Probá de nuevo." } });
    return route.continue();
  });
  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByText("No pudimos cargar las historias. Probá de nuevo.")).toBeVisible();
  await page.getByRole("button", { name: "Reintentar", exact: true }).click();
  await expect(page.getByRole("region", { name: "Historias", exact: true })).toBeVisible();
  await expect.poll(() => loads).toBe(2);
});

// ---------- Reaccionar y responder ----------
// Van en este archivo a propósito: las pruebas de Historias comparten el feed y tienen que correr de a una.

type Account = Awaited<ReturnType<typeof createAccount>>;

async function publish(baseURL: string, page: Page, account: Account, colors: string[]) {
  await signIn(page, account);
  const api = await request.newContext({ baseURL, storageState: await page.context().storageState(), extraHTTPHeaders: { Origin: baseURL } });
  try {
    for (const color of colors) {
      const buffer = await sharp({ create: { width: 360, height: 640, channels: 3, background: color } }).png().toBuffer();
      const res = await api.post("/api/stories", { multipart: { file: { name: "historia.png", mimeType: "image/png", buffer } } });
      expect(res.ok(), await res.text()).toBe(true);
    }
    await waitUntilChecked(api);
  } finally {
    await api.dispose();
  }
}

async function openStoryOf(page: Page, name: string) {
  await page.goto("/historias");
  await expect(page.getByRole("region", { name: "Historias", exact: true })).toBeVisible();
  await page.locator(".story-pager .stories-appbar").getByRole("button", { name: "Personas", exact: true }).click();
  await page.locator(".story-person").filter({ hasText: name }).click();
  await expect(page.locator(".story-pager__name")).toHaveText(name);
}

test("reaccionar a una historia: la ve quien la publicó y tocar la misma la saca", async ({ page, browser, baseURL }) => {
  const author = await createAccount(baseURL!, "Autora Reacciones");
  const authorContext = await browser.newContext({ baseURL: baseURL!, serviceWorkers: "block" });
  const authorPage = await authorContext.newPage();
  await publish(baseURL!, authorPage, author, ["#4f7cac"]);

  const fan = await createAccount(baseURL!, "Quien Reacciona");
  await signIn(page, fan);
  await openStoryOf(page, author.name);
  const foot = page.locator(".story-pager__foot");
  await foot.getByRole("button", { name: "Reaccionar a esta historia" }).click();
  const sheet = page.getByRole("dialog", { name: "Reaccionar" });
  await expect(sheet).toBeVisible();
  await expect(page.locator(".story-pager__bar-fill")).toHaveCSS("animation-play-state", "paused");
  await sheet.getByRole("button", { name: "Fuego", exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(foot.getByRole("button", { name: /^Tu reacción: Fuego/ })).toBeVisible();
  // Al cerrar la hoja, el foco vuelve al visor y la historia sigue
  await expect(page.locator(".story-pager__bar-fill")).toHaveCSS("animation-play-state", "running");

  await authorPage.goto("/historias");
  await openStoryOf(authorPage, "Tu historia");
  await expect(authorPage.getByRole("button", { name: "Responder en privado" })).toHaveCount(0);
  await authorPage.getByRole("button", { name: "1 reacción", exact: true }).click();
  await expect(authorPage.getByRole("dialog", { name: "Reacciones" }).locator(".story-person")).toContainText([fan.name]);

  await foot.getByRole("button", { name: /^Tu reacción/ }).click();
  await page.getByRole("dialog", { name: "Reaccionar" }).getByRole("button", { name: "Fuego", exact: true }).click();
  await expect(foot.getByRole("button", { name: "Reaccionar a esta historia" })).toBeVisible();
  await authorContext.close();
});

test("responder una historia: si falla no se pierde el texto, y abre el chat con la historia citada", async ({ page, browser, baseURL }) => {
  const author = await createAccount(baseURL!, "Autora Respuestas");
  const authorContext = await browser.newContext({ baseURL: baseURL!, serviceWorkers: "block" });
  const authorPage = await authorContext.newPage();
  await publish(baseURL!, authorPage, author, ["#7c4fac"]);

  await signIn(page, await createAccount(baseURL!, "Quien Responde"));
  await openStoryOf(page, author.name);
  await page.getByRole("button", { name: "Responder en privado" }).click();
  const sheet = page.getByRole("dialog", { name: `Responder a ${author.name}` });
  await expect(sheet.getByLabel("Tu mensaje")).toBeFocused();
  await expect(sheet.getByRole("button", { name: "Enviar" })).toBeDisabled();
  await sheet.getByLabel("Tu mensaje").fill("Qué buena foto");
  await page.route("**/api/conversations/*/messages", (route) => route.fulfill({ status: 503, json: { error: "Probá de nuevo en un rato." } }), { times: 1 });
  await sheet.getByRole("button", { name: "Enviar" }).click();
  await expect(sheet.getByRole("alert")).toBeVisible();
  await expect(sheet.getByLabel("Tu mensaje")).toHaveValue("Qué buena foto");
  await sheet.getByRole("button", { name: "Enviar" }).click();

  await expect(page).toHaveURL(/\/mensajes\/[^/]+$/);
  const bubble = page.locator(".bubble").filter({ hasText: "Qué buena foto" });
  await expect(bubble).toHaveCount(1);
  await expect(bubble).toContainText("Respondiste a su historia");
  await expect.poll(() => bubble.locator(".story-quote img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

  await authorPage.goto(new URL(page.url()).pathname);
  const received = authorPage.locator(".bubble").filter({ hasText: "Qué buena foto" });
  await expect(received).toContainText("Respondió a tu historia");
  const { people } = await authorPage.evaluate(() => fetch("/api/stories").then((r) => r.json())) as { people: { mine?: boolean; stories: { id: string }[] }[] };
  const own = people.find((p) => p.mine)!.stories[0].id;
  await authorPage.evaluate((id) => fetch(`/api/stories/${id}`, { method: "DELETE" }), own);
  await authorPage.reload();
  await expect(received).toContainText("Esa historia ya no está");
  await authorContext.close();
});

test("el visor solo pide las fotos cercanas y el pie entra a 375 px en los dos temas", async ({ page, baseURL }) => {
  const now = Date.now();
  const people = Array.from({ length: 6 }, (_, p) => ({
    id: `persona-${p}`, name: `Persona ${p}`, age: 30, photo: null,
    stories: Array.from({ length: 5 }, (_, s) => ({
      id: `h${p}-${s}`, url: `/api/stories/h${p}-${s}/photo`, thumb: `/api/stories/h${p}-${s}/photo?s=thumb`, ai: null,
      createdAt: new Date(now - 60_000).toISOString(), expiresAt: new Date(now + 3_600_000).toISOString(),
    })),
  }));
  const photo = await sharp({ create: { width: 360, height: 640, channels: 3, background: "#4f7cac" } }).webp().toBuffer();
  const asked = new Set<string>();
  await signIn(page, await createAccount(baseURL!, "Quien Mira Pocas"));
  await page.route("**/api/stories", (route) => route.fulfill({ json: { people, nextCursor: null } }));
  await page.route("**/api/stories/*/photo*", (route) => {
    asked.add(new URL(route.request().url()).pathname.split("/")[3]);
    return route.fulfill({ contentType: "image/webp", body: photo });
  });
  await page.goto("/historias");
  await expect(page.locator(".story-pager__bar-fill")).toBeVisible();
  await page.waitForTimeout(500);
  expect([...asked].sort()).toEqual(["h0-0", "h0-1", "h1-0"]);
  await page.locator(".story-pager").press("ArrowRight");
  await expect.poll(() => asked.has("h0-2")).toBe(true);

  for (const theme of ["oscuro", "penumbra"]) {
    await page.evaluate((name) => {
      if (name === "oscuro") delete document.documentElement.dataset.theme;
      else document.documentElement.dataset.theme = name;
    }, theme);
    for (const name of ["Responder en privado", "Reaccionar a esta historia"]) {
      const box = (await page.getByRole("button", { name }).boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(375);
      expect(box.y + box.height).toBeLessThanOrEqual(812);
    }
  }
});

for (const theme of ["oscuro", "penumbra"]) {
  test(`mientras se revisa, quien publicó ve el aviso y se va solo (${theme}, 375 px)`, async ({ page, baseURL }) => {
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    const account = await createAccount(baseURL!, "Historia en Revisión");
    await publish(baseURL!, page, account, ["#4f7cac"]);
    let checking = true;
    await page.route((url) => url.pathname === "/api/stories", async (route) => {
      const response = await route.fetch();
      const { people } = await response.json() as { people: { mine?: true; stories: object[] }[] };
      const own = people.filter((person) => person.mine)
        .map((person) => ({ ...person, stories: person.stories.map((story) => ({ ...story, ...(checking && { checking }) })) }));
      await route.fulfill({ json: { people: own, nextCursor: null } });
    });
    await page.route("**/api/stories/mine", async (route) => {
      const response = await route.fetch();
      const { stories } = await response.json() as { stories: object[] };
      await route.fulfill({ json: { stories: stories.map((story) => ({ ...story, ...(checking && { checking }) })) } });
    });
    await page.goto("/historias");
    const meta = page.locator(".story-pager__meta");
    await expect(meta).toHaveText("Revisando la foto · 1 de 1");
    expect((await meta.boundingBox())!.height).toBeLessThan(24); // en un solo renglón
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    await page.screenshot({ path: test.info().outputPath(`revisando-${theme}.png`) });
    checking = false;
    await expect(meta).toHaveText("hace un momento · 1 de 1", { timeout: 10_000 });
    await deleteAllStories(baseURL!, account);
  });
}

test("si la revisión tarda, pregunta cada vez menos y solo por las propias", async ({ page, baseURL }) => {
  const account = await createAccount(baseURL!, "Historia que Espera");
  await publish(baseURL!, page, account, ["#4f7cac"]);
  const { people } = await page.evaluate(() => fetch("/api/stories").then((r) => r.json())) as { people: { mine?: true; stories: object[] }[] };
  const own = people.filter((person) => person.mine)
    .map((person) => ({ ...person, stories: person.stories.map((story) => ({ ...story, checking: true })) }));
  let feeds = 0;
  let asked = 0;
  await page.route((url) => url.pathname === "/api/stories", (route) => {
    feeds += 1;
    return route.fulfill({ json: { people: own, nextCursor: null } });
  });
  await page.route("**/api/stories/mine", (route) => {
    asked += 1;
    return route.fulfill({ json: { stories: own[0]!.stories } });
  });
  await page.clock.install();
  await page.goto("/historias");
  await expect(page.locator(".story-pager__meta")).toHaveText("Revisando la foto · 1 de 1");
  const opened = feeds;
  // Unos tres minutos, de a 5 segundos. Preguntando siempre cada 4 serían unas 36 veces
  for (let i = 0; i < 36; i += 1) {
    await page.clock.fastForward(5_000);
    await page.waitForTimeout(30);
  }
  expect(asked).toBeGreaterThanOrEqual(4);
  expect(asked).toBeLessThanOrEqual(10);
  expect(feeds, "el feed entero no se vuelve a pedir").toBe(opened);
  await deleteAllStories(baseURL!, account);
});
