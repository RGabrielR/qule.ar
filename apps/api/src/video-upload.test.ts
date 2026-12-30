import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const bytes = (data: Buffer | string) => {
  const b = Buffer.from(data as string);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const mp4Head = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypisom"), Buffer.alloc(32)]);
const webmHead = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(32)]);

/** ffmpeg de verdad si está (en el CI, el de la imagen de producción); se fija antes de poner el de mentira. */
const realFfmpeg = process.env.FFMPEG_PATH ?? "ffmpeg";
const hasFfmpeg = (() => {
  try { execFileSync(realFfmpeg, ["-version"], { stdio: "ignore" }); return true; } catch { return false; }
})();

// El ffmpeg de mentira es un script con #!, que Windows no ejecuta (EFTYPE). En el CI (Linux) corre siempre.
const windows = process.platform === "win32" && "en Windows no se puede ejecutar un script con #! en lugar de ffmpeg";

test("a ffmpeg solo llegan videos, con el formato fijo y sin acceso a la red", { skip: windows }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "qule-videos-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  // Un ffmpeg que solo anota cómo lo llamaron y pasa el trabajo al de verdad, si hay
  const log = join(dir, "llamadas.jsonl");
  const fake = join(dir, "ffmpeg.mjs");
  await writeFile(log, "");
  await writeFile(fake, `#!${process.execPath}
import { appendFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const args = process.argv.slice(2);
if (args[0] === "-version") process.exit(0);
appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + "\\n");
if (!${hasFfmpeg}) process.exit(1);
process.exit(spawnSync(${JSON.stringify(realFfmpeg)}, args, { stdio: "inherit" }).status ?? 1);
`);
  await chmod(fake, 0o700);
  Object.assign(process.env, { DATA_DIR: dir, DATABASE_URL: "", STORAGE: "disk", NODE_ENV: "test", FFMPEG_PATH: fake });
  const { saveVideo } = await import("./storage.js");
  const calls = async () => (await readFile(log, "utf8")).split("\n").filter(Boolean).map((l) => JSON.parse(l) as string[]);

  // Listas y otros textos que ffmpeg abriría por su cuenta, aunque digan ser un video
  for (const fakeVideo of [
    "#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\nfile:///etc/hostname\n#EXT-X-ENDLIST\n",
    "ffconcat version 1.0\nfile '/etc/hostname'\n",
    "<?xml version=\"1.0\"?><MPD></MPD>",
    "RIFF\0\0\0\0AVI ",
    "",
  ]) await assert.rejects(saveVideo(bytes(fakeVideo)), /Formato de video inválido/);
  assert.deepEqual(await calls(), []);

  // Los que empiezan como un video se abren con su formato, sin adivinar
  for (const [head, format] of [[mp4Head, "mov"], [webmHead, "matroska"]] as const) {
    await writeFile(log, "");
    await assert.rejects(saveVideo(bytes(head)));
    const [first] = await calls();
    const input = first.indexOf("-i");
    assert.deepEqual(first.slice(input - 4, input), ["-f", format, "-protocol_whitelist", "file"]);
    assert.ok(first.includes("-nostdin"));
  }

  if (!hasFfmpeg) return t.diagnostic("sin ffmpeg: no se prueba un video de verdad");
  for (const [name, codec] of [["clip.mp4", "libx264"], ["clip.mov", "libx264"], ["clip.webm", "libvpx"]]) {
    const clip = join(dir, name);
    execFileSync(realFfmpeg, ["-v", "error", "-f", "lavfi", "-i", "color=c=gray:s=64x48:d=2", "-pix_fmt", "yuv420p", "-c:v", codec, clip], { stdio: "ignore" });
    await writeFile(log, "");
    const saved = await saveVideo(bytes(await readFile(clip)));
    assert.match(saved.key, /\.mp4$/);
    assert.ok(saved.posterKey);
    assert.equal(saved.seconds, 2, name);
    const all = await calls();
    assert.equal(all.length, 2, "el video y su miniatura");
    for (const args of all) assert.ok(args.indexOf("-protocol_whitelist") < args.indexOf("-i") && args.includes("-f") && args.includes("-nostdin"));
  }
});
