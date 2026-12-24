// Corre las pruebas del API, cada archivo en su proceso, igual que `tsx --test`.
//
// La diferencia: a veces Node se cierra solo en el medio de una prueba (nodejs/node#67556, pasa con WebAssembly, y
// PGlite lo usa) y el CI queda en rojo sin que nada esté mal. Si un archivo falló por eso, se corre una vez más, solo
// ese archivo. Cualquier otra falla queda como falla, y si el segundo intento también falla, también.
// Cuando el arreglo llegue a Node 24, se puede volver a `tsx --test src/*.test.ts`.
import { globSync } from "node:fs";
import path from "node:path";
import { run } from "node:test";
import { spec } from "node:test/reporters";
import { crashedFiles } from "./crashed-files.mjs";

const args = process.argv.slice(2);
const files = (args.length ? args : globSync("src/*.test.ts")).map((file) => path.resolve(file)).sort();

async function runFiles(list) {
  const failed = new Set();
  const stderr = new Map();
  const stream = run({ files: list, concurrency: true, execArgv: ["--import", "tsx"] });
  stream.on("test:fail", ({ file, name }) => failed.add(path.resolve(file ?? name)));
  stream.on("test:stderr", ({ file, message }) => stderr.set(path.resolve(file), (stderr.get(path.resolve(file)) ?? "") + message));
  for await (const chunk of stream.compose(new spec())) process.stdout.write(chunk);
  return { failed: [...failed], stderr };
}

const first = await runFiles(files);
const crashed = crashedFiles(first.failed, first.stderr);
let failed = first.failed;
if (crashed.length) {
  console.log(`\nNode se cerró solo en ${crashed.map((file) => path.basename(file)).join(", ")} (nodejs/node#67556). Lo corro una vez más.\n`);
  const again = await runFiles(crashed);
  failed = [...failed.filter((file) => !crashed.includes(file)), ...again.failed];
}
process.exit(failed.length ? 1 : 0);
