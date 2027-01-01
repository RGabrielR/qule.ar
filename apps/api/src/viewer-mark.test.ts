import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { burnViewerMark } from "./viewerMark.js";

const photo = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 70, g: 110, b: 90 } } }).webp().toBuffer();

test("la marca visible queda escrita en la foto, del mismo tamaño, con el texto escapado", async () => {
  for (const [width, height] of [[900, 1200], [1200, 800], [24, 24]] as const) {
    const original = await photo(width, height);
    const marked = await burnViewerMark(original, `Ana <b>&"' · seed-ana · 27/11 15:03`);
    const meta = await sharp(marked).metadata();
    assert.equal(meta.width, width);
    assert.equal(meta.height, height);
    const [a, b] = await Promise.all([original, marked].map((img) => sharp(img).raw().toBuffer()));
    let changed = 0;
    for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 16) changed++;
    // Se nota en una parte de la foto, sin taparla entera
    assert.ok(changed > a.length * 0.005, `${width}x${height}: casi sin marca (${changed})`);
    assert.ok(changed < a.length * 0.5, `${width}x${height}: tapa demasiado (${changed})`);
  }
});

test("dos personas reciben copias distintas de la misma foto", async () => {
  const original = await photo(800, 800);
  const [ana, beto] = await Promise.all([
    burnViewerMark(original, "Ana · seed-ana · 27/11 15:03"),
    burnViewerMark(original, "Beto · seed-bet · 27/11 15:03"),
  ]);
  assert.notDeepEqual(ana, beto);
});

test("la marca cubre toda la foto: no queda ningún pedazo grande sin nombre para recortar", async () => {
  for (const [width, height] of [[900, 1200], [1200, 500], [480, 480]] as const) {
    const original = await photo(width, height);
    for (const label of ["Al · seed-ana0 · 27/11", "Un nombre bastante largo de veras · seed-ana0 · 27/11"]) {
      const [a, b] = await Promise.all([original, await burnViewerMark(original, label)].map((img) => sharp(img).raw().toBuffer()));
      const third = Math.round(Math.min(width, height) / 3);
      const strip = Math.round(Math.min(width, height) / 15);
      // Pedazos cuadrados, y franjas finitas a lo ancho y a lo alto: los espacios entre nombres no tienen que alinearse
      for (const [w, h] of [[third, third], [width, strip], [strip, height]]) {
        for (let top = 0; top + h <= height; top += h) for (let left = 0; left + w <= width; left += w) {
          let changed = 0;
          for (let y = top; y < top + h; y++) for (let x = left; x < left + w; x++) {
            const i = (y * width + x) * 3;
            if (Math.abs(a[i] - b[i]) > 16) changed++;
          }
          assert.ok(changed > w * h * 0.02, `${width}x${height} «${label}», ${w}x${h} en ${left},${top}: ${(100 * changed / w / h).toFixed(1)} %`);
        }
      }
    }
  }
});

test("en JPEG sale con la misma marca, y lo transparente queda oscuro como el visor", async () => {
  const label = "Ana · seed-ana · 27/11";
  const original = await photo(900, 1200);
  const [webp, jpeg] = await Promise.all([burnViewerMark(original, label), burnViewerMark(original, label, "jpeg")]);
  const meta = await sharp(jpeg).metadata();
  assert.deepEqual([meta.format, meta.width, meta.height], ["jpeg", 900, 1200]);
  const [a, b] = await Promise.all([webp, jpeg].map((img) => sharp(img).greyscale().raw().toBuffer()));
  let far = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 24) far++;
  assert.ok(far < a.length * 0.01, `la marca cambió en ${far} píxeles`);

  // Blanco pero transparente: sin fondo, el JPEG mostraría ese blanco escondido
  const clear = await sharp({ create: { width: 600, height: 600, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 0 } } }).webp({ lossless: true, exact: true }).toBuffer();
  const { channels } = await sharp(await burnViewerMark(clear, label, "jpeg")).stats();
  assert.equal(channels.length, 3);
  for (const { mean } of channels) assert.ok(mean < 60, `quedó clara (${mean})`);
});
