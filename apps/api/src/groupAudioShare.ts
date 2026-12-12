import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { APP_NAME, palette, themes } from "./brand.js";
import { audioJob, readGroupAudio } from "./storage.js";

const SIZE = 720;
const WAVE = { width: 600, height: 180 };

/** Sin caracteres de control (rompen el SVG) y con lo demás escapado. */
const clean = (text: string) => text.replace(/\p{C}/gu, "").replace(/[<>&'"]/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** La placa: la onda del audio, "qule.ar" y quién lo guardó. No dice de quién es la voz. */
async function card(wave: Buffer, label: string) {
  const { bg, text, muted } = themes.oscuro;
  // "Nombre · ID · fecha" (ver viewerLabel.ts). El nombre puede tener " · "
  const parts = label.split(" · ");
  const name = [...parts.slice(0, -2).join(" · ")].slice(0, 30).join("");
  const line = (y: number, size: number, fill: string, value: string, weight = 400) =>
    `<text x="${SIZE / 2}" y="${y}" text-anchor="middle" font-family="DejaVu Sans, Verdana, sans-serif" font-size="${size}" font-weight="${weight}" fill="${fill}">${clean(value)}</text>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"><rect width="100%" height="100%" fill="${bg}"/>` +
    line(140, 64, palette.accent, APP_NAME, 700) + line(192, 24, muted, "Nota de voz") +
    line(560, 22, muted, "Guardado por") + line(602, 30, text, name, 700) + line(642, 22, muted, parts.slice(-2).join(" · ")) + "</svg>";
  return sharp(Buffer.from(svg)).composite([{ input: wave, left: (SIZE - WAVE.width) / 2, top: 280 }]).png().toBuffer();
}

/**
 * Arma el video para guardar o compartir una nota de voz. La marca va en la imagen, como la de las fotos privadas
 * (viewerMark.ts): si el audio circula, se sabe de qué cuenta salió. Se hace en el momento y no se guarda.
 */
export async function groupAudioVideo(key: string, label: string): Promise<Buffer | null> {
  const audio = await readGroupAudio(key);
  if (!audio) return null;
  return audioJob(async (work, ffmpeg) => {
    const [source, wave, image, output] = ["audio.m4a", "wave.png", "card.png", "output.mp4"].map((name) => path.join(work, name));
    await writeFile(source, audio);
    await ffmpeg(["-i", source, "-filter_complex", `showwavespic=s=${WAVE.width}x${WAVE.height}:colors=${palette.accent.replace("#", "0x")}`, "-frames:v", "1", wave]);
    await writeFile(image, await card(await readFile(wave), label));
    // Imagen fija y sin recodificar el audio: casi no usa procesador
    await ffmpeg([
      "-loop", "1", "-framerate", "10", "-i", image, "-i", source, "-map", "0:v", "-map", "1:a", "-map_metadata", "-1",
      "-c:v", "libx264", "-preset", "ultrafast", "-tune", "stillimage", "-pix_fmt", "yuv420p", "-threads", "1",
      "-c:a", "copy", "-shortest", "-t", "62", "-movflags", "+faststart", output,
    ]);
    return readFile(output);
  }, 5_000);
}
