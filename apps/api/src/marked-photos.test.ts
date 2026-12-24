import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { markAlbumImage, verifyAlbumImage } from "./albumWatermark.js";
import { forgetFile } from "./fileCache.js";
import { heldLabel, KEEP_MS, limits, markedPhoto, MAX_AT_ONCE, markedPhotosStats, sweepMarkedPhotos } from "./markedPhotos.js";
import { burnViewerMark } from "./viewerMark.js";

const photo = await sharp({ create: { width: 900, height: 1200, channels: 3, background: { r: 128, g: 128, b: 128 }, noise: { type: "gaussian", mean: 128, sigma: 20 } } })
  .webp({ quality: 82 }).toBuffer();
const ANA = "Ana · seed-ana · 27/11 15:03";
const BETO = "Beto · seed-bet · 27/11 15:03";

/** Pide la foto y cuenta cuántas veces hubo que leerla (o sea, marcarla de nuevo). */
function viewing(fileKey: string) {
  let reads = 0;
  const read = async () => { reads++; return photo; };
  return {
    reads: () => reads,
    see: (label: string, now?: number, extra: { keep?: boolean; variant?: string } = {}) => markedPhoto({ fileKey, label, keep: true, read, ...extra }, now),
  };
}

test("la misma persona recibe la copia guardada; otra persona u otro tamaño, la suya", async () => {
  const v = viewing("a.webp");
  const [first, together] = await Promise.all([v.see(ANA), v.see(ANA)]);
  assert.equal(first, together);
  assert.equal(await v.see(ANA), first);
  assert.equal(v.reads(), 1);
  assert.notDeepEqual(await v.see(BETO), first);
  assert.equal(v.reads(), 2);
  await v.see(ANA, undefined, { variant: "thumb" });
  assert.equal(v.reads(), 3);
});

test("la copia vence, y vencida no queda en memoria", async () => {
  const v = viewing("b.webp");
  const t0 = Date.now();
  await v.see(ANA, t0);
  await v.see(ANA, t0 + KEEP_MS - 1);
  assert.equal(v.reads(), 1);
  await v.see(ANA, t0 + KEEP_MS);
  assert.equal(v.reads(), 2);
  sweepMarkedPhotos(t0 + 3 * KEEP_MS);
  assert.deepEqual(markedPhotosStats(), { copies: 0, bytes: 0 });
});

test("al borrar la foto se olvidan las copias, también la que se estaba haciendo", async () => {
  const v = viewing("c.webp");
  await Promise.all([v.see(ANA), v.see(BETO)]);
  forgetFile("c.webp");
  assert.deepEqual(markedPhotosStats(), { copies: 0, bytes: 0 });
  const inFlight = v.see(ANA);
  forgetFile("c.webp");
  await inFlight;
  assert.deepEqual(markedPhotosStats(), { copies: 0, bytes: 0 });
});

test("las temporales no se guardan, y si el archivo no está o falla no queda nada", async () => {
  const v = viewing("d.webp");
  await v.see(ANA, undefined, { keep: false });
  await v.see(ANA, undefined, { keep: false });
  assert.equal(v.reads(), 2);
  assert.equal(await markedPhoto({ fileKey: "e.webp", label: ANA, keep: true, read: async () => null }), null);
  await assert.rejects(markedPhoto({ fileKey: "f.webp", label: ANA, keep: true, read: async () => { throw new Error("disco"); } }));
  assert.deepEqual(markedPhotosStats(), { copies: 0, bytes: 0 });
});

test("no pasa el tope de memoria: se van las que hace más que no se miran", async (t) => {
  const normal = limits.maxBytes;
  t.after(() => { limits.maxBytes = normal; sweepMarkedPhotos(Date.now() + 2 * KEEP_MS); });
  const views = Array.from({ length: 5 }, (_, i) => viewing(`g${i}.webp`));
  // La misma foto y la misma marca: todas las copias pesan igual. Entran tres.
  const size = (await views[0].see(ANA))!.length;
  limits.maxBytes = size * 3.5;
  await views[1].see(ANA);
  await views[2].see(ANA);
  await views[0].see(ANA); // la vuelve a mirar: ahora la más vieja es la 1
  await views[3].see(ANA);
  await views[4].see(ANA);
  assert.deepEqual(markedPhotosStats(), { copies: 3, bytes: size * 3 });
  for (const i of [0, 3, 4]) await views[i].see(ANA);
  assert.deepEqual(views.map((v) => v.reads()), [1, 1, 1, 1, 1], "las que quedaron no se marcan de nuevo");
  await views[1].see(ANA);
  assert.equal(views[1].reads(), 2, "la que salió, sí");
});

test("el texto de la marca se mantiene un rato, por persona", async () => {
  let made = 0;
  const make = async (id: string) => `${id} ${++made}`;
  const t0 = Date.now();
  assert.equal(await heldLabel("x", make, t0), "x 1");
  assert.equal(await heldLabel("x", make, t0 + KEEP_MS - 1), "x 1");
  assert.equal(await heldLabel("y", make, t0), "y 2");
  assert.equal(await heldLabel("x", make, t0 + KEEP_MS), "x 3");
  await assert.rejects(heldLabel("z", async () => { throw new Error("base"); }, t0));
  assert.equal(await heldLabel("z", make, t0), "z 4");
});

test("no marca más de dos a la vez, y si una falla las demás siguen", async () => {
  let now = 0;
  let most = 0;
  const done: number[] = [];
  const all = await Promise.allSettled(Array.from({ length: 7 }, (_, i) => markedPhoto({
    fileKey: `t${i}.webp`, label: ANA, keep: false,
    read: async () => {
      most = Math.max(most, ++now);
      await new Promise((resolve) => setTimeout(resolve, 5));
      now--;
      done.push(i);
      if (i < 2) throw new Error("disco");
      return null;
    },
  })));
  assert.equal(most, MAX_AT_ONCE);
  assert.deepEqual(done, [0, 1, 2, 3, 4, 5, 6], "en orden de llegada");
  assert.deepEqual(all.map((r) => r.status), ["rejected", "rejected", ...Array(5).fill("fulfilled")]);
  // Los lugares se devolvieron todos
  assert.ok(await markedPhoto({ fileKey: "t.webp", label: ANA, keep: false, read: async () => photo }));
});

test("codificando una sola vez quedan las dos marcas, y la de Moderación se reconoce igual o mejor", async () => {
  const watermark = { secret: Buffer.alloc(32, 7), fileKey: "h.webp", viewerId: "seed-ana", thumb: false };
  const once = (await markedPhoto({ fileKey: "h.webp", label: ANA, watermark, keep: false, read: async () => photo }))!;
  const twice = await markAlbumImage(await burnViewerMark(photo, ANA), watermark); // como se hacía antes
  const [now, before] = await Promise.all([once, twice].map((copy) => verifyAlbumImage(photo, copy, watermark)));
  assert.equal(now.match, true);
  assert.ok(now.score >= before.score * 0.95, `${now.score} contra ${before.score}`);
  assert.equal((await verifyAlbumImage(photo, once, { ...watermark, viewerId: "seed-bet" })).match, false);
  // La visible también está: se parece a la copia con solo esa marca mucho más que a la foto limpia
  const px = (b: Buffer) => sharp(b).removeAlpha().raw().toBuffer();
  const [a, clean, visible] = await Promise.all([px(once), px(photo), px(await burnViewerMark(photo, ANA))]);
  const far = (b: Buffer) => { let n = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 24) n++; return n; };
  assert.ok(far(visible) < far(clean) / 2, `${far(visible)} contra ${far(clean)}`);
});
