import { expect, request, test } from "@playwright/test";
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
  await touchSwipe(page, { x: 90, y: 160 }, { x: 300, y: 160 });
  await expect(page).toHaveURL(/\/historias\/nueva$/);
  await expect(page.getByRole("heading", { name: "Nueva historia" })).toBeVisible();
  await expect(page.locator(".tabbar")).toBeVisible();
  await expect(page.getByRole("button", { name: "Cerrar la cámara" })).toBeVisible();

  // Hacia la izquierda sigue la navegación normal: Gente -> Grupos.
  await page.getByRole("link", { name: "Gente", exact: true }).click();
  await expect(page).toHaveURL(/\/cerca$/);
  await swipeLeft(page);
  await expect(page).toHaveURL(/\/grupos$/);
});

test("saca una foto, la repite, publica y la puede borrar del visor", async ({ page, baseURL }) => {
  await page.addInitScript(fakeCamera);
  const account = await createAccount(baseURL!, "Cámara Historia");
  await signIn(page, account);
  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByText("Todavía no hay historias.")).toBeVisible();
  await page.getByRole("button", { name: "Agregar", exact: true }).click();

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
  await expect(page.getByRole("dialog", { name: "Historias" })).toBeVisible();
  await expect(page.locator(".tabbar")).toBeVisible();
  await page.getByRole("button", { name: "Personas", exact: true }).click();
  await page.locator(".story-person").filter({ hasText: "Tu historia" }).click();
  await expect(page.getByRole("heading", { name: "Tu historia" })).toBeVisible();
  await expect(page.locator(".story-pager__bar")).toHaveCount(1);
  await expect(page.locator(".story-pager__bar-fill")).toHaveCSS("animation-duration", "10s");
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[0]).toBe(keys[1]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Borrar esta historia" }).click();
  await expect(page.getByRole("dialog", { name: "Historias" })).toHaveCount(0);
  await expect(page.getByText("Todavía no hay historias.")).toBeVisible();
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
  } finally {
    await authorApi.dispose();
  }

  const reporter = await createAccount(baseURL!, "Quien Reporta");
  await signIn(page, reporter);
  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Historias" })).toBeVisible();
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
  } finally {
    await authorApi.dispose();
  }

  const viewer = await createAccount(baseURL!, "Quien Mira");
  await signIn(page, viewer);
  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Historias" })).toBeVisible();
  await page.getByRole("button", { name: "Personas", exact: true }).click();
  await page.locator(".story-person").filter({ hasText: author.name }).click();

  await expect(page.getByRole("heading", { name: author.name })).toBeVisible();
  await expect(page.locator(".story-pager__bar")).toHaveCount(2);
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 2");
  await expect(page.locator(".story-pager__bar--done")).toHaveCount(0);

  // Las fotos de una misma persona se pasan tocando los costados; el encabezado no se esconde.
  const track = page.locator('.story-pager__person[data-active="true"] .story-pager__track');
  const currentStory = () => track.evaluate((el) => Math.round(el.scrollLeft / el.clientWidth));
  await page.mouse.click(330, 300);
  await expect(page.locator(".story-pager__meta")).toContainText("2 de 2");
  await expect.poll(currentStory).toBe(1);
  await expect(page.locator(".story-pager__chrome")).toBeVisible();
  await page.mouse.click(40, 300);
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 2");
  await expect.poll(currentStory).toBe(0);
  await expect(page.locator(".story-pager__chrome")).toBeVisible();

  // El vertical cambia de persona y, al final de la última, muestra el cierre.
  await page.locator(".story-pager").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByText("Eso es todo por ahora")).toBeVisible();
  await page.keyboard.press("ArrowUp");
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
    } finally {
      await api.dispose();
    }
  }

  const viewer = await createAccount(baseURL!, "Quien Mira Gestos");
  await signIn(page, viewer);
  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Historias" })).toBeVisible();
  await page.getByRole("button", { name: "Personas", exact: true }).click();
  await page.locator(".story-person").filter({ hasText: first.name }).click();
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 2");

  // El swipe horizontal dentro del visor cambia de pestaña, no de foto.
  await touchSwipe(page, { x: 320, y: 400 }, { x: 70, y: 400 });
  await expect(page).toHaveURL(/\/mensajes$/, { timeout: 5000 });

  await page.getByRole("link", { name: "Historias", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Historias" })).toBeVisible();
  await page.getByRole("button", { name: "Personas", exact: true }).click();
  await page.locator(".story-person").filter({ hasText: first.name }).click();
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 2");

  // El gesto vertical cambia de persona y el encabezado sigue visible.
  await touchSwipe(page, { x: 187, y: 620 }, { x: 187, y: 180 });
  await expect(page.getByRole("heading", { name: second.name })).toBeVisible({ timeout: 5000 });
  await expect(page.locator(".story-pager__meta")).toContainText("1 de 1");
  await expect(page.locator(".story-pager__chrome")).toBeVisible();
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
  await page.getByRole("button", { name: "Publicar", exact: true }).click();
  await expect(page).toHaveURL(/\/historias$/);
  await expect(page.getByRole("dialog", { name: "Historias" })).toBeVisible();
  await expect(page.locator(".tabbar")).toBeVisible();
  await page.getByRole("button", { name: "Personas", exact: true }).click();
  await page.locator(".story-person").filter({ hasText: "Tu historia" }).click();
  await expect(page.getByRole("heading", { name: "Tu historia" })).toBeVisible();
});
