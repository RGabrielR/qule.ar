import { markAlbumImage, type Watermark } from "./albumWatermark.js";
import { onBroadcast } from "./shared.js";
import { burnViewerMark, viewerMarkedPixels, type MarkedFormat } from "./viewerMark.js";

/**
 * Copias ya marcadas de las fotos privadas, para no volver a marcar la misma foto cada vez que la misma persona la mira.
 *
 * - Cada copia es de una sola persona: la clave lleva la marca entera (nombre, ID y día), el archivo y el tamaño.
 * - Esto no decide quién puede ver qué. El permiso se chequea antes, en cada pedido (ver /api/files y la foto de un
 *   grupo): quitar un acceso o bloquear corta al toque, aunque la copia siga acá.
 * - Al borrar una foto se olvidan sus copias en todos los procesos (forgetFile).
 * - Viven solo en la memoria del proceso, nunca en el disco, y como mucho KEEP_MS. Las temporales y las de un "para ya"
 *   no se guardan (`keep: false`).
 */

/** Cuánto se guarda una copia. También es lo más que puede tardar en verse un cambio de nombre o de día en la marca. */
export const KEEP_MS = 5 * 60_000;
/** Tope de memoria por proceso. Al llegar, se van las que hace más que no se miran. */
export const limits = { maxBytes: 48 * 1024 * 1024 };

type Copy = { fileKey: string; until: number; bytes: number; image: Promise<Buffer | null> };
/** En orden de uso: la última mirada queda al final. */
const copies = new Map<string, Copy>();
let total = 0;

function drop(id: string) {
  const copy = copies.get(id);
  if (!copy) return;
  copies.delete(id);
  total -= copy.bytes;
}

/** Saca las vencidas, así una copia no queda en memoria esperando que alguien la pida. */
export function sweepMarkedPhotos(now = Date.now()) {
  for (const [id, copy] of copies) if (copy.until <= now) drop(id);
  for (const [id, label] of labels) if (label.until <= now) labels.delete(id);
}
setInterval(sweepMarkedPhotos, 60_000).unref();

onBroadcast("forgetFile", (key) => {
  for (const [id, copy] of copies) if (copy.fileKey === key) drop(id);
});

const labels = new Map<string, { until: number; text: Promise<string> }>();

/**
 * El texto de la marca de una persona, guardado por KEEP_MS: así no se lo pregunta a la base en cada foto.
 */
export function heldLabel(viewerId: string, make: (viewerId: string) => Promise<string>, now = Date.now()): Promise<string> {
  const held = labels.get(viewerId);
  if (held && held.until > now) return held.text;
  const text = make(viewerId);
  labels.set(viewerId, { until: now + KEEP_MS, text });
  text.catch(() => { if (labels.get(viewerId)?.text === text) labels.delete(viewerId); });
  return text;
}

/**
 * Cuántas fotos marca a la vez cada proceso. Node tiene cuatro lugares para el trabajo pesado, y leer cualquier archivo
 * usa los mismos: si todos están marcando, las fotos públicas y las miniaturas esperan. Así quedan dos libres.
 */
export const MAX_AT_ONCE = 2;
let marking = 0;
const waiting: (() => void)[] = [];

/** Espera su turno, en orden de llegada. */
async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  // Quien termina le pasa su lugar a la que sigue: por eso `marking` no baja si hay alguien esperando
  if (marking >= MAX_AT_ONCE) await new Promise<void>((resolve) => waiting.push(resolve));
  else marking++;
  try {
    return await work();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else marking--;
  }
}

type Request = {
  fileKey: string;
  variant?: string;
  /** Lo que va escrito en la foto: quién la mira (ver viewerLabel.ts). */
  label: string;
  /** Marca invisible de Moderación, solo en las fotos de álbum. */
  watermark?: Watermark;
  /** En qué sale (ver viewerMark.ts). Con la marca invisible es siempre webp. */
  format?: MarkedFormat;
  /** false: no guardar la copia (fotos temporales). */
  keep: boolean;
  /** Lee la foto sin marcar. Si hay una copia guardada, no se llama. */
  read: () => Promise<Buffer | null>;
};

/** La foto marcada para quien la mira, o null si el archivo no está. Quien llama ya tiene que haber chequeado el permiso. */
export function markedPhoto({ fileKey, variant, label, watermark, format, keep, read }: Request, now = Date.now()): Promise<Buffer | null> {
  const make = () => inTurn(async () => {
    const image = await read();
    if (!image) return null;
    if (!watermark) return burnViewerMark(image, label, format);
    // Primero la marca visible con quién mira y después la invisible de Moderación (que tiene que quedar intacta).
    // Pasan en píxeles de una a la otra: la foto se codifica una sola vez, que es lo que más procesador lleva.
    return markAlbumImage(await viewerMarkedPixels(image, label), watermark);
  });
  if (!keep) return make();

  const id = JSON.stringify([label, fileKey, variant ?? "", watermark?.viewerId ?? "", format ?? ""]);
  const saved = copies.get(id);
  if (saved && saved.until > now) {
    copies.delete(id);
    copies.set(id, saved);
    return saved.image;
  }
  drop(id);
  const copy: Copy = { fileKey, until: now + KEEP_MS, bytes: 0, image: make() };
  // Se guarda antes de que termine: si la misma persona pide la foto dos veces juntas, se marca una sola vez
  copies.set(id, copy);
  copy.image.then((image) => {
    if (copies.get(id) !== copy) return; // la borraron mientras se marcaba
    if (!image) return drop(id);
    copy.bytes = image.length;
    total += image.length;
    for (const oldest of copies.keys()) {
      if (total <= limits.maxBytes) break;
      drop(oldest);
    }
  }, () => { if (copies.get(id) === copy) drop(id); });
  return copy.image;
}

/** Para las pruebas y para medir. */
export const markedPhotosStats = () => ({ copies: copies.size, bytes: total });
