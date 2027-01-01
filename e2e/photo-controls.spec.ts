import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { createAccount, signIn, uniqueName } from "./fixtures";

test.use({ viewport: { width: 375, height: 812 } });

test("borrar y pasar al álbum se pueden tocar en 44 x 44, sin pisarse", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Ana Botones"));
  await page.goto("/yo/editar");
  const buffer = await sharp({ create: { width: 600, height: 800, channels: 3, background: { r: 90, g: 140, b: 120 } } }).jpeg().toBuffer();
  await page.locator('input[type="file"]').first().setInputFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer });
  await page.getByRole("dialog", { name: "Recortá la foto" }).getByRole("button", { name: "Subir foto", exact: true }).click();
  const item = page.locator(".photos__item").first();
  await expect(item).toBeVisible();
  await item.scrollIntoViewIfNeeded();

  // Cuántos puntos de la foto, uno por píxel, tocan cada botón
  const areas = await item.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const found: Record<string, { x: Set<number>; y: Set<number> }> = {};
    for (let y = 0; y < 70; y++) for (let x = 0; x < box.width; x++) {
      const label = document.elementFromPoint(box.left + x + 0.5, box.top + y + 0.5)?.closest("button")?.getAttribute("aria-label");
      if (!label) continue;
      found[label] ??= { x: new Set(), y: new Set() };
      found[label].x.add(x);
      found[label].y.add(y);
    }
    return Object.fromEntries(Object.entries(found).map(([label, { x, y }]) => [label, [x.size, y.size]]));
  });
  for (const label of ["Borrar foto", "Pasar al álbum privado"]) {
    expect(areas[label][0], label).toBeGreaterThanOrEqual(43);
    expect(areas[label][1], label).toBeGreaterThanOrEqual(43);
    // El dibujo no cambia
    expect((await item.getByRole("button", { name: label }).boundingBox())!.width).toBe(28);
  }
});

test("en un grupo que ya no tiene fotos, los mensajes con foto dicen que no está disponible", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Ana Sin Fotos"));
  const created = await page.request.post("/api/groups", { headers: { Origin: baseURL! }, data: { name: uniqueName("Sin fotos"), description: "Prueba" } });
  await expect(created).toBeOK();
  const { id } = await created.json();
  let pilot = false;
  await page.route((url) => url.pathname === `/api/groups/${id}`, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    (body.group ?? body).photoPilot = pilot;
    await route.fulfill({ response, json: body });
  });
  await page.route((url) => url.pathname === `/api/groups/${id}/messages`, (route) => route.fulfill({ json: { queued: [], hasMore: false, messages: [{
    id: "foto-1", groupId: id, body: "", status: "published", scheduledAt: new Date().toISOString(), photo: "available",
    author: { id: "beto", name: "Beto", photo: null, explicit: false }, replyTo: null, reactions: [],
  }] } }));
  await page.goto(`/grupos/${id}`);
  await expect(page.getByText("Foto no disponible.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Ver foto", exact: true })).toHaveCount(0);

  pilot = true;
  await page.reload();
  await expect(page.getByRole("button", { name: "Ver foto", exact: true })).toBeVisible();
  await expect(page.getByText("Foto no disponible.")).toHaveCount(0);
  // La pantalla puede estar volviendo a pedir el grupo justo cuando termina la prueba
  await page.unrouteAll({ behavior: "ignoreErrors" });
});
