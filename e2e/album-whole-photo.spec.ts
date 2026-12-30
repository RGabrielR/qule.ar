import { expect, test, type Page } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

/** Una foto inventada con los bordes de otro color: si se recorta, el borde desaparece. */
async function framedPhoto(page: Page, width: number, height: number) {
  const base64 = await page.evaluate(([w, h]) => {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "red";
    context.fillRect(0, 0, w, h);
    context.fillStyle = "blue";
    context.fillRect(60, 60, w - 120, h - 120);
    return canvas.toDataURL("image/png").split(",")[1];
  }, [width, height]);
  return { name: `foto-${width}x${height}.png`, mimeType: "image/png", buffer: Buffer.from(base64, "base64") };
}

/** Tamaño de la foto guardada y cuántos de sus cuatro bordes se conservan. */
async function savedPhoto(page: Page, url: string) {
  return page.evaluate(async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement("canvas");
    const { naturalWidth: width, naturalHeight: height } = image;
    Object.assign(canvas, { width, height });
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const isRed = (x: number, y: number) => {
      const [r, , b] = context.getImageData(x, y, 1, 1).data;
      return r > 150 && b < 100;
    };
    const edges = [isRed(width / 2, 8), isRed(width / 2, height - 9), isRed(8, height / 2), isRed(width - 9, height / 2)];
    return { width, height, edges: edges.filter(Boolean).length };
  }, url);
}

async function uploadPhoto(page: Page, isPrivate: boolean, size: [number, number], zoom?: string) {
  const file = await framedPhoto(page, ...size);
  await page.locator('input[type="file"]').nth(isPrivate ? 1 : 0).setInputFiles(file);
  const crop = page.getByRole("dialog", { name: "Recortá la foto" });
  const frame = crop.getByLabel("Encuadre de la foto");
  await expect(frame).toBeVisible();
  const box = (await frame.boundingBox())!;
  const overflow = await crop.evaluate((dialog) => dialog.scrollWidth - dialog.clientWidth);
  if (zoom) await crop.getByRole("slider", { name: "Zoom" }).fill(zoom);
  const saved = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/api/me/photos"));
  await crop.getByRole("button", { name: isPrivate ? "Subir al álbum" : "Subir foto", exact: true }).click();
  const response = await saved;
  expect(response.status()).toBe(200);
  await expect(crop).toBeHidden();
  return { box, overflow, photo: await savedPhoto(page, (await response.json()).url) };
}

test("en el álbum privado las fotos se suben enteras y en el perfil siguen en 4:5", async ({ page, baseURL }) => {
  await signIn(page, await createAccount(baseURL!, "Fotos Enteras"));
  await page.goto("/yo/editar");

  for (const size of [[1080, 1920], [1600, 900]] as [number, number][]) {
    const { box, overflow, photo } = await uploadPhoto(page, true, size);
    const ratio = size[0] / size[1];
    expect(Math.abs(box.width / box.height - ratio)).toBeLessThan(0.02);
    expect(overflow).toBe(0);
    expect(Math.abs(photo.width / photo.height - ratio)).toBeLessThan(0.01);
    expect(Math.max(photo.width, photo.height)).toBe(1200);
    expect(photo.edges).toBe(4);
  }

  // Con el zoom se puede recortar igual
  const zoomed = await uploadPhoto(page, true, [1080, 1920], "2");
  expect(zoomed.photo.edges).toBe(0);

  const profile = await uploadPhoto(page, false, [1080, 1920]);
  expect(profile.photo.width / profile.photo.height).toBeCloseTo(0.8, 2);
});
