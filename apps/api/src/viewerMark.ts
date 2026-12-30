import sharp, { type Sharp } from "sharp";
import { palette } from "./brand.js";

/**
 * Marca de agua visible con quién está mirando, escrita en los píxeles de la foto (ver Watermark.tsx en la web).
 *
 * Antes se dibujaba solo en el navegador, encima de la foto: arrastrar la imagen a otra app (o "Guardar imagen", o
 * bajarla por su dirección) se llevaba la foto limpia. Ahora la escribe el servidor en cada foto privada que mira
 * alguien que no es quien la subió, así cualquier copia sale marcada. Lleva el nombre, un ID corto (el nombre se puede
 * repetir o cambiar) y el día (ver viewerLabel.ts).
 */

/** Para no reventar con imágenes enormes armadas a propósito (las subidas ya vienen achicadas a 1200 px). */
const MAX_PIXELS = 40_000_000;

const escapeXml = (text: string) => text.replace(/[<>&'"]/g, (ch) => `&#${ch.charCodeAt(0)};`);

/**
 * Escribe la marca en diagonal, repetida por toda la foto, clara y con un borde oscuro finito para que se lea sobre
 * fondos claros y oscuros sin tapar la foto (como la de la web: -28°, 22 % de opacidad).
 *
 * Se dibuja un azulejo chico con el texto ya inclinado, que se repite por la foto sin que se noten las uniones. No
 * depende del tamaño de la foto, solo del de la letra: el mismo sirve para casi todas las fotos que mira una persona.
 */
export async function burnViewerMark(image: Buffer, label: string, format: MarkedFormat = "webp"): Promise<Buffer> {
  if (format === "jpeg") {
    // El JPEG no guarda transparencia: lo transparente queda con el fondo del visor
    const marked = await withViewerMark(image, label, (input) => input.flatten({ background: palette.mediaBg }));
    return (marked ?? sharp(image)).jpeg({ quality: 80, optimiseCoding: false }).toBuffer();
  }
  const marked = await withViewerMark(image, label);
  // effort bajo: se codifica al mirarla, y la diferencia de peso es mínima
  return marked ? marked.webp({ quality: 82, effort: 1 }).toBuffer() : image;
}

/**
 * En qué sale la foto marcada. Comprimir es lo que más procesador lleva: `jpeg` usa cerca de la mitad en total, a cambio
 * de pesar hasta un tercio más. Conviene cuando se marca en cada vista y la copia no se guarda (las historias).
 */
export type MarkedFormat = "webp" | "jpeg";

/** Lo mismo, en píxeles sin codificar: para seguir con la marca invisible sin codificar la foto dos veces. */
export async function viewerMarkedPixels(image: Buffer, label: string): Promise<Buffer | Raw> {
  const marked = await withViewerMark(image, label);
  return marked ? raw(marked.toColourspace("srgb")) : image;
}

async function withViewerMark(image: Buffer, label: string, prepare = (input: Sharp) => input): Promise<Sharp | null> {
  const input = prepare(sharp(image, { limitInputPixels: MAX_PIXELS }).rotate());
  const { width = 0, height = 0, orientation } = await input.metadata();
  // Con la orientación de la cámara, ancho y alto pueden venir cruzados
  const [w, h] = orientation && orientation >= 5 ? [height, width] : [width, height];
  if (!w || !h) return null;
  let tile = await tileFor(label, Math.max(11, Math.round(Math.min(w, h) / 30)));
  // Foto más chica que el azulejo (un nombre largo, una miniatura): sharp no deja pegar algo más grande. Se usa la
  // esquina de abajo a la izquierda, por donde siempre pasa el nombre: en otra, una foto mínima podría quedar sin marca
  if (tile.info.width > w || tile.info.height > h) {
    const [width, height] = [Math.min(w, tile.info.width), Math.min(h, tile.info.height)];
    tile = await raw(sharp(tile.data, { raw: tile.info }).extract({ left: 0, top: tile.info.height - height, width, height }));
  }
  const { data, info } = tile;
  return input.composite([{ input: data, raw: info, tile: true, left: 0, top: 0 }]);
}

function tileFor(label: string, size: number): Promise<Raw> {
  const key = `${size}|${label}`;
  let tile = tiles.get(key);
  // Se guarda antes de que termine: si se piden varias fotos juntas, se dibuja una sola vez
  if (!tile) {
    const pending = drawTile(label, size);
    tile = pending;
    // Si falla, se olvida, salvo que mientras tanto se haya guardado otro
    pending.catch(() => { if (tiles.get(key) === pending) tiles.delete(key); });
  }
  // La última usada queda al final, y si no entran más se va la primera
  tiles.delete(key);
  tiles.set(key, tile);
  if (tiles.size > MAX_TILES) tiles.delete(tiles.keys().next().value!);
  return tile;
}

export type Raw = { data: Buffer; info: { width: number; height: number; channels: 4 } };
/** Azulejos guardados por proceso. Suelen pesar entre 200 KB y 2 MB, según el nombre y el tamaño de la letra. */
const MAX_TILES = 48;
const tiles = new Map<string, Promise<Raw>>();
const raw = async (image: Sharp): Promise<Raw> => {
  const { data, info } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, info: { width: info.width, height: info.height, channels: 4 } };
};

const ANGLE = (28 * Math.PI) / 180;

/**
 * El azulejo con el texto inclinado -28°. Su diagonal es un renglón entero: al repetirlo, el renglón que sale por una
 * punta entra por la otra. Entre una diagonal y la siguiente van más renglones, corridos para que no queden en columna.
 */
function drawTile(label: string, size: number): Promise<Raw> {
  const row = 0.66 * size * label.length + size * 4;
  const width = Math.round(row * Math.cos(ANGLE));
  const height = Math.round(row * Math.sin(ANGLE));
  // Con el ancho y el alto redondeados, el ángulo exacto es el de la diagonal
  const angle = Math.atan2(height, width);
  // Con menos de tres, los espacios entre nombres vuelven a alinearse (pasa con los nombres muy cortos)
  const rows = Math.max(3, Math.round((height * Math.cos(angle)) / (size * 3.4)));
  const step = height / rows;
  const text = escapeXml(label);
  let lines = "";
  for (let i = 0; i < rows; i++) {
    // Cuánto va corrido a lo largo de la diagonal. Para atrás: para adelante, los espacios entre nombres quedan a la
    // misma altura y se arma una franja sin marca, fácil de recortar
    const shift = -i / rows;
    // Cada renglón se repite alrededor, así lo que se corta en un borde sigue en el de enfrente
    for (let dx = -1; dx <= 3; dx++) for (let dy = -1; dy <= 2; dy++) {
      const x = (shift + dx) * width;
      const y = i * step - (shift - dy) * height;
      lines += `<text transform="translate(${x} ${y}) rotate(${(-angle * 180) / Math.PI})" text-anchor="middle" dy="0.35em">${text}</text>`;
    }
  }
  return raw(sharp(Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    `<g font-family="DejaVu Sans, Verdana, sans-serif" font-size="${size}" font-weight="600" fill="${palette.onMedia}" fill-opacity="0.24" ` +
    `stroke="${palette.mediaBg}" stroke-opacity="0.16" stroke-width="${Math.max(1, size / 9)}" paint-order="stroke">${lines}</g></svg>`,
  )));
}
