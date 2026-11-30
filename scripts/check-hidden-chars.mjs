// Falla si en el repo hay caracteres invisibles o que cambian la dirección del texto.
//
// Sirven para esconder cosas a quien lee el código o la documentación:
//   - "Trojan Source": un control de dirección (U+202E, U+2066…) hace que el código se vea distinto de lo que hace.
//   - Prompt injection escondido: las etiquetas Unicode (U+E0000–U+E007F) y los caracteres de ancho cero no se ven
//     en GitHub ni en el editor, pero una IA que lee el archivo sí los lee como texto.
// Ver AGENTS.md, "Contenido no confiable (prompt injection)".
//
// Se permite U+200D (unión de ancho cero) porque lo usan los emojis compuestos. Si un archivo necesita uno de estos
// caracteres a propósito (por ejemplo, una prueba), escribilo con su escape (\u202E) en lugar del carácter.
// Uso: node scripts/check-hidden-chars.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const HIDDEN = /[\u{E0000}-\u{E007F}\u202A-\u202E\u2066-\u2069\u200B\u200C\u200E\u200F\u2060\u061C\u180E\uFEFF]/gu;
const NAMES = {
  0x200b: "espacio de ancho cero", 0x200c: "no unión de ancho cero", 0x200e: "marca izquierda a derecha",
  0x200f: "marca derecha a izquierda", 0x2060: "unión de palabras", 0x061c: "marca de letra árabe",
  0x180e: "separador de vocal mongol", 0xfeff: "BOM / ancho cero",
};
const nameOf = (cp) =>
  NAMES[cp] ??
  (cp >= 0xe0000 ? "etiqueta Unicode (texto invisible)" : cp >= 0x2066 && cp <= 0x2069 ? "aislamiento de dirección" : "control de dirección");

// Solo archivos de texto versionados; las imágenes, modelos y fuentes no se revisan
const BINARY = /\.(png|jpe?g|gif|webp|ico|svgz|avif|heic|onnx|woff2?|ttf|otf|pdf|mp4|mov|webm|zip|gz|wasm)$/i;
const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter((f) => f && !BINARY.test(f));

const problems = [];
for (const file of files) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    continue; // borrado en el árbol de trabajo
  }
  if (!HIDDEN.test(text)) continue;
  HIDDEN.lastIndex = 0;
  text.split("\n").forEach((line, i) => {
    for (const m of line.matchAll(HIDDEN)) {
      const cp = m[0].codePointAt(0);
      problems.push(`${file}:${i + 1}:${m.index + 1}  U+${cp.toString(16).toUpperCase().padStart(4, "0")} (${nameOf(cp)})`);
    }
  });
}

if (problems.length) {
  console.error(
    "Hay caracteres invisibles o de dirección en el repo. Pueden esconder código o instrucciones para una IA:\n" +
      problems.map((p) => "- " + p).join("\n") +
      "\nSacalos, o si hacen falta a propósito escribilos con su escape (por ejemplo \\u202E). Ver AGENTS.md.",
  );
  process.exit(1);
}
console.log(`Sin caracteres invisibles (${files.length} archivos).`);
