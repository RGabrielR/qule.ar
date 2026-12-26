import sharp from "sharp";
import { readFile, writeFile, mkdtemp } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { burnViewerMark } from "/app/apps/api/src/viewerMark.js";
const rss = () => Math.round(+readFileSync("/proc/self/status", "utf8").match(/VmRSS:\s+(\d+)/)![1] / 1024);
const dir = await mkdtemp("/tmp/b-");
const photos: Buffer[] = [];
for (const [w, h] of [[900, 1200], [1200, 900], [1080, 1080], [675, 1200]]) {
  const noise = await sharp({ create: { width: w / 4 | 0, height: h / 4 | 0, channels: 3, background: "#888", noise: { type: "gaussian", mean: 128, sigma: 40 } } }).png().toBuffer();
  photos.push(await sharp(noise).resize(w, h).webp({ quality: 82 }).toBuffer());
}
const files: string[] = [];
for (let i = 0; i < 60; i++) { const f = `${dir}/${i}`; await writeFile(f, Buffer.alloc(8000 + i * 9000, i)); files.push(f); }
const start = rss(); let peak = start; const times: number[] = [];
const watch = setInterval(() => { peak = Math.max(peak, rss()); }, 100);
const cpu = process.cpuUsage(), t0 = performance.now();
const TOTAL = 240; let next = 0;
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let i = next++; i < TOTAL; i = next++) {
    const t = performance.now();
    await Promise.all([burnViewerMark(photos[i % 4], `Persona ${i % 30} · 1a2b3c4d · 26/12 15:03`), ...Array.from({ length: 12 }, (_, k) => readFile(files[(i * 7 + k * 5) % 60]))]);
    times.push(performance.now() - t);
  }
}));
const wall = performance.now() - t0, c = process.cpuUsage(cpu);
clearInterval(watch); const after = rss();
await new Promise((r) => setTimeout(r, 15000));
times.sort((a, b) => a - b);
console.log("RESULTADO", process.argv[2], JSON.stringify({ sharpHilos: sharp.concurrency(), inicio: start, pico: peak, alTerminar: after, quieto15s: rss(), cpuMsPorFoto: Math.round((c.user + c.system) / 1000 / TOTAL), fotosPorSeg: +(TOTAL / wall * 1000).toFixed(1), p50: Math.round(times[TOTAL / 2]), p95: Math.round(times[TOTAL * .95 | 0]) }));
