import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { GROUP_TAG_SECTIONS, isGroupTag } from "@mortero/shared/groupTags";
import { classifyGroup, parseGroupSearch, unknownTopicTags } from "@mortero/shared/groupTopics";
import { eq } from "drizzle-orm";
import { Hono } from "hono";

test("Temas y zonas según el nombre y la descripción", () => {
  assert.deepEqual(unknownTopicTags(isGroupTag), [], "todas las etiquetas de las reglas están en la lista");
  const all = GROUP_TAG_SECTIONS.flatMap(({ tags }) => tags);
  assert.equal(new Set(all).size, all.length, "ninguna etiqueta está repetida");

  const cases: [string, string | null, string[], string[]][] = [
    ["Vóley los jueves", null, ["#deporte"], []],
    ["Fútbol 5 en Salta", null, ["#futbol", "#deporte"], ["#salta"]],
    ["Zona Norte Tucumán", null, [], ["#tucuman"]],
    ["Zona norte", "Para gente de CABA", [], ["#gba-norte"]],
    ["Cruising CABA, GBA", null, ["#cruising-y-saunas"], ["#caba"]],
    ["Concepción del Uruguay", null, [], ["#entre-rios"]],
    ["Montevideo, Uruguay", null, [], ["#uruguay"]],
    ["Peronistas", null, ["#politica"], []],
    ["Club de lectura", "Sin política, solo libros", ["#lectura"], []],
    ["Romper ropa", "Fetiche de romper ropa en la previa", ["#fetiches"], []],
    ["Amantes de varones trans", null, ["#trans-y-no-binaries"], []],
    ["Pelopincho", null, ["#pool-party"], []],
    ["Vih positivos", null, [], []],
    ["420", null, [], []],
    ["Compartir", null, [], []],
    ["CAI", "Para hinchas", ["#futbol"], []],
    ["Gente independiente", null, [], []],
  ];
  for (const [name, about, topics, zones] of cases) assert.deepEqual(classifyGroup(name, about), { topics, zones }, name);
  assert.ok(classifyGroup("Cine, libros, música y yoga").topics.length <= 3);
});

test("Lo que se escribe en el buscador", () => {
  const tags = (q: string) => parseGroupSearch(q).terms.map((t) => t.tags);
  assert.deepEqual(tags("vóley"), [["#deporte"]]);
  assert.deepEqual(tags("jugar a la pelota"), [["#futbol"]]);
  assert.deepEqual(tags("cine en CABA"), [["#cine-y-series"], ["#caba"]]);
  assert.deepEqual(tags("depor"), [["#deporte"]], "a medio escribir");
  assert.deepEqual(tags("tucumna"), [["#tucuman"]], "con un error");
  assert.equal(parseGroupSearch("salta").nearOf, "Salta");
  assert.equal(parseGroupSearch("salta jujuy").nearOf, null);
  assert.equal(parseGroupSearch("de").terms.length, 1);
  assert.equal(parseGroupSearch("   ").terms.length, 0);
});

test("Buscar y filtrar grupos", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "qule-buscar-grupos-"));
  process.env.DATA_DIR = dir;
  delete process.env.DATABASE_URL;
  delete process.env.SMTP_URL;
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => { await closeDb(); await rm(dir, { recursive: true, force: true }); });
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { groupRoutes } = await import("./routes/groups.js");
  const { tagExistingGroups } = await import("./groupAutoTags.js");
  const app = new Hono().route("/", groupRoutes);
  const credentials = { email: "ana@example.com", password: "clave-para-pruebas" };
  const { user } = await auth.api.signUpEmail({ body: { ...credentials, name: "ana" } });
  await db.insert(schema.profile).values({ userId: user.id, displayName: "ana", birthdate: "1990-01-01" });
  const login = await auth.api.signInEmail({ body: credentials, asResponse: true });
  const cookie = login.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
  const send = (method: string, url: string, body: unknown) =>
    app.request(url, { method, headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) });

  // Grupos de antes: sin revisar. El último ya tenía un tema puesto a mano.
  await db.insert(schema.group).values([
    { id: "voley", name: "Voley" },
    { id: "pelota", name: "Fútbol ⚽" },
    { id: "salta", name: "Salta" },
    { id: "jujuy", name: "Gente de Jujuy" },
    { id: "cordoba", name: "CORDOBA" },
    { id: "cine", name: "Salidas al Cine - Caba" },
    { id: "parte", name: "Para compartir", description: "100% real" },
    { id: "propio", name: "Yoga en Rosario", tags: ["#lectura", "#oso"] },
  ]);
  assert.equal(await tagExistingGroups(), 7);
  assert.equal(await tagExistingGroups(), 0, "una sola vez");
  const tagsOf = async (id: string) => (await db.select({ tags: schema.group.tags }).from(schema.group).where(eq(schema.group.id, id)))[0].tags;
  assert.deepEqual(await tagsOf("propio"), ["#lectura", "#oso", "#santa-fe"], "el tema elegido queda; se suma la zona");

  async function find(query: string) {
    const r = await app.request(`/groups/all?${query}`, { headers: { cookie } });
    assert.equal(r.status, 200, query);
    return await r.json() as { groups: { id: string; near: boolean }[]; nearOf: string | null };
  }
  const ids = async (q: string) => (await find(new URLSearchParams({ q }).toString())).groups.map((g) => g.id);
  assert.deepEqual((await ids("vóley"))[0], "voley", "el que lo dice en el nombre, primero");
  assert.deepEqual((await ids("deportes")).sort(), ["pelota", "voley"]);
  assert.deepEqual(await ids("jugar a la pelota"), ["pelota"]);
  assert.deepEqual(await ids("córdoba"), ["cordoba", "propio"], "sin importar la tilde; después, Rosario, que es vecina");
  assert.deepEqual(await ids("cine caba"), ["cine"]);
  assert.deepEqual(await ids("arte"), [], "arte no es comp-arte");
  assert.deepEqual(await ids("compar"), ["parte"], "lo que no está en el diccionario se busca en cualquier parte");
  assert.deepEqual(await ids("100%"), ["parte"]);
  assert.deepEqual(await ids("50%"), []);
  for (const odd of ["(", "a.b*", "\\", "[x", "'", "_"]) await ids(odd);

  const salta = await find("q=salta");
  assert.equal(salta.nearOf, "Salta");
  assert.deepEqual(salta.groups.map((g) => [g.id, g.near]), [["salta", false], ["jujuy", true]]);

  const filter = async (...tags: string[]) => (await find(new URLSearchParams({ tags: tags.join(",") }).toString())).groups.map((g) => g.id).sort();
  assert.deepEqual(await filter("#salta", "#jujuy"), ["jujuy", "salta"], "varias zonas: alcanza con una");
  assert.deepEqual(await filter("#cine-y-series", "#salta"), [], "tema y zona: los dos");
  assert.deepEqual(await filter("#lectura", "#oso"), ["propio"]);
  assert.deepEqual(await filter("#lectura", "#oso", "#twink"), [], "las de personas, todas");

  // Al crear se completan solas; lo que guarda el dueño después, queda
  const created = await (await send("POST", "/groups", { name: "Libros en Mendoza" })).json() as { id: string };
  assert.deepEqual(await tagsOf(created.id), ["#lectura", "#mendoza"]);
  assert.equal((await send("PATCH", `/groups/${created.id}`, { tags: [] })).status, 200);
  assert.equal(await tagExistingGroups(), 0);
  assert.deepEqual(await tagsOf(created.id), []);
});
