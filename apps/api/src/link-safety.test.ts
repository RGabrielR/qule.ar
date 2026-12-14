import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const dataDir = await mkdtemp(path.join(tmpdir(), "qule-links-"));
process.env.DATA_DIR = dataDir;
const { LinkLists, downloadLinkLists, isDangerousLink, parseList, reloadLinkLists, urlKey } = await import("./linkSafety.js");

test.after(() => rm(dataDir, { recursive: true, force: true }));

test("lee solo dominios y links válidos de las listas", () => {
  assert.deepEqual(parseList("domains", "# comentario\n\nEstafa.TEST.\nno es un dominio\n<script>\nok-1.example.test\n"),
    ["estafa.test", "ok-1.example.test"]);
  assert.deepEqual(parseList("urls", "https://Sites.Example.test/phish/#x\njavascript:alert(1)\nbasura\n"),
    ["sites.example.test/phish"]);
  // Un sitio enorme nunca se bloquea entero, aunque una lista lo marque por error
  assert.deepEqual(parseList("domains", "docs.google.com\nmercadopago.com.ar\ndocs-google.com\n"), ["docs-google.com"]);
  assert.equal(urlKey("https://a.test/b/?c=1#d"), "a.test/b/?c=1");
});

test("marca el dominio listado y sus subdominios, y los links exactos en sitios compartidos", () => {
  const lists = new LinkLists();
  lists.add("domains", ["estafa.test"]);
  lists.add("urls", [urlKey("https://sites.example.test/phish")!]);
  assert.equal(lists.isDangerous("https://estafa.test/login"), true);
  assert.equal(lists.isDangerous("https://banco.ESTAFA.test./"), true);
  assert.equal(lists.isDangerous("https://noestafa.test/"), false);
  assert.equal(lists.isDangerous("https://sites.example.test/phish/"), true);
  assert.equal(lists.isDangerous("https://sites.example.test/otra"), false);
  assert.equal(lists.isDangerous("no es un link"), false);
});

test("baja las listas, las guarda y conserva la anterior si una descarga falla", async () => {
  const ok = (body: string) => async () => new Response(body);
  let calls = 0;
  await downloadLinkLists((async (url: string | URL | Request) => {
    calls++;
    return String(url).includes("openphish") ? ok("https://sites.example.test/phish\n")() : ok("# x\nestafa.test\n")();
  }) as typeof fetch);
  assert.equal(calls, 2);
  await reloadLinkLists();
  assert.equal(isDangerousLink("https://www.estafa.test/"), true);
  assert.equal(isDangerousLink("https://sites.example.test/phish"), true);

  await downloadLinkLists((async () => new Response("caído", { status: 503 })) as typeof fetch);
  assert.equal(await readFile(path.join(dataDir, "link-lists", "phishing-army.txt"), "utf8"), "estafa.test");
  await reloadLinkLists();
  assert.equal(isDangerousLink("https://estafa.test/"), true);
  assert.equal(isDangerousLink("https://qule.ar/grupos/general"), false);
});
