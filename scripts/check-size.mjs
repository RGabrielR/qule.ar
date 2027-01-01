// Controla cuánto código baja el celu al abrir la app, para que no vuelva a crecer sin que nos demos cuenta.
// Suma, ya comprimidos, el archivo principal y los que index.html manda a bajar junto con él. Las pantallas que bajan
// aparte (ver lazyPage en apps/web/src/App.tsx) no cuentan.
//
// Si falla: fijate si lo que sumaste puede bajar aparte. Si de verdad hace falta al abrir, subí el tope en el mismo PR
// y contá por qué. Uso: npm run build && npm run size
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const LIMIT_KB = 170;
const dist = new URL("../apps/web/dist/", import.meta.url);

const html = readFileSync(new URL("index.html", dist), "utf8");
const files = [...new Set([...html.matchAll(/(?:src|href)="\/(assets\/[^"]+\.js)"/g)].map((m) => m[1]))];
if (!files.length) {
  console.error("No encontré el código en apps/web/dist/index.html. Corré antes npm run build.");
  process.exit(1);
}
const sizes = files.map((file) => ({ file, kb: gzipSync(readFileSync(new URL(file, dist))).length / 1024 }));
const total = sizes.reduce((sum, s) => sum + s.kb, 0);
for (const { file, kb } of sizes) console.log(`${kb.toFixed(1).padStart(7)} KB  ${file}`);
if (total > LIMIT_KB) {
  console.error(`Al abrir la app se bajan ${total.toFixed(1)} KB de código comprimido y el tope es ${LIMIT_KB}. Ver scripts/check-size.mjs.`);
  process.exit(1);
}
console.log(`Al abrir se bajan ${total.toFixed(1)} KB de código comprimido (tope: ${LIMIT_KB}).`);
