import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import cartel from "./cartel.mjs";
import { HORARIO, instante, proximo } from "./horario.mjs";
import { deNombre, leerPedido } from "./pedido.mjs";

const plantilla = readFileSync(new URL("./aws.yml", import.meta.url), "utf8");
const lunes = instante("2026-12-28", "10:00");
const texto = (dia, hora, tiempo = "2 horas") => `### Día\n\n${dia}\n\n### Desde qué hora\n\n${hora}\n\n### Cuánto tiempo\n\n${tiempo}\n\n### Qué querés probar\n\nUn PR`;

test("el horario del cartel coincide con el que prende y apaga la máquina", () => {
  assert.deepEqual(HORARIO, { dias: [1, 2, 3, 4, 5], desde: "18:00", hasta: "21:00" });
  // Se prende diez minutos antes de abrir
  assert.match(plantilla, /cron\(50 17 \? \* MON-FRI \*\)/);
  assert.match(plantilla, /cron\(0 21 \? \* MON-FRI \*\)/);
  assert.match(plantilla, /\$\(date \+%u\) <= 5 && ahora >= 1745 && ahora < 2100/);
});

test("el próximo horario", () => {
  assert.equal(instante("2026-02-30", "10:00"), NaN);
  assert.deepEqual(proximo(lunes), { desde: instante("2026-12-28", "18:00"), hasta: instante("2026-12-28", "21:00"), abierto: false });
  assert.equal(proximo(instante("2026-12-28", "19:00")).abierto, true);
  // El viernes a la noche, lo que sigue es el lunes; un pedido aprobado va antes
  const viernes = instante("2027-01-01", "22:00");
  assert.equal(proximo(viernes).desde, instante("2027-01-04", "18:00"));
  const pedido = { desde: instante("2027-01-02", "15:00"), hasta: instante("2027-01-02", "17:00") };
  assert.equal(proximo(viernes, [pedido]).desde, pedido.desde);
});

test("los pedidos se validan antes de agendar", () => {
  const p = leerPedido(texto("2026-12-29", "14:00"), 7, lunes);
  assert.equal(p.prender.cuando, "at(2026-12-29T14:00:00)");
  assert.equal(p.apagar.cuando, "at(2026-12-29T16:00:00)");
  assert.deepEqual(deNombre(p.apagar.nombre), { desde: p.desde, hasta: p.hasta });
  assert.ok(p.apagar.nombre.length <= 64, "AWS admite hasta 64 caracteres");
  for (const [mal, ocupados] of [
    [texto("29/12/2026", "14:00")], [texto("2026-12-29", "14")], [texto("2026-12-29", "14:00", "12 horas")],
    [texto("2026-02-30", "14:00")], [texto("2026-12-28", "09:00")], [texto("2027-02-01", "14:00")],
    [texto("2026-12-29", "17:00")], [texto("2026-12-29", "14:00"), [{ desde: p.desde, hasta: p.hasta }]], [""],
    [texto("2026-12-29; rm -rf /", "14:00")],
  ]) assert.ok(leerPedido(mal, 7, lunes, ocupados).error, mal);
});

test("el cartel tapa solo cuando la máquina está apagada", async (t) => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const pedir = (accept) => new Request("https://prueba.example.test/", { headers: { accept } });
  globalThis.fetch = async () => new Response("hola", { status: 200 });
  const prendida = await cartel.fetch(pedir("text/html"), {}, null, lunes);
  assert.equal(await prendida.text(), "hola");
  assert.equal(prendida.headers.get("x-robots-tag"), "noindex, nofollow");
  // Un 503 de la app no es la máquina apagada
  globalThis.fetch = async () => new Response("ocupada", { status: 503 });
  assert.equal(await (await cartel.fetch(pedir("text/html"), {}, null, lunes)).text(), "ocupada");

  globalThis.fetch = async () => new Response("", { status: 530 });
  const apagada = await cartel.fetch(pedir("text/html"), {}, null, lunes);
  const html = await apagada.text();
  assert.equal(apagada.status, 503);
  assert.equal(apagada.headers.get("retry-after"), String(8 * 3600));
  assert.match(html, /Abrimos hoy a las 18/);
  assert.doesNotMatch(html, /undefined|NaN|\[object/);
  assert.match((await (await cartel.fetch(pedir("application/json"), {}, null, lunes)).json()).error, /apagado/);
});
