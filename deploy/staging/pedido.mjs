// Lee un pedido de prueba (el issue que arma .github/ISSUE_TEMPLATE/prueba.yml) y dice cuándo prender y apagar.
// El texto lo escribe cualquiera: acá se valida todo y nada de lo que dice se ejecuta.
import { pathToFileURL } from "node:url";
import { enArgentina, fijos, instante, proximo } from "./horario.mjs";

const MINUTO = 60_000;
const MARGEN = 15 * MINUTO; // Lo que tarda en apagarse del todo y volver a prenderse
const MAX_DIAS = 14;

const campo = (texto, titulo) => {
  const partes = texto.replaceAll("\r", "").split(/^### /m);
  return (partes.find((p) => p.startsWith(`${titulo}\n`)) ?? "").slice(titulo.length).trim();
};

/** "pedido-42-apagar-20261228T1500-20261228T1700" a { desde, hasta }. Null si no es el nombre de un pedido. */
export function deNombre(nombre) {
  const m = /^pedido-\d+-apagar-(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)-(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)$/.exec(nombre);
  return m && { desde: instante(`${m[1]}-${m[2]}-${m[3]}`, `${m[4]}:${m[5]}`), hasta: instante(`${m[6]}-${m[7]}-${m[8]}`, `${m[9]}:${m[10]}`) };
}

/** Devuelve { error } o el pedido listo para agendar. `ocupados` son los otros pedidos ya aprobados. */
export function leerPedido(texto, numero, ahora, ocupados = []) {
  const dia = campo(texto, "Día");
  const hora = campo(texto, "Desde qué hora");
  const horas = Number(/^([123])\b/.exec(campo(texto, "Cuánto tiempo"))?.[1]);
  if (!/^\d{4}-\d\d-\d\d$/.test(dia)) return { error: "El día va así: 2026-12-28." };
  if (!/^\d\d:\d\d$/.test(hora)) return { error: "La hora va así: 15:00." };
  if (!horas) return { error: "Se puede pedir por 1, 2 o 3 horas." };
  const desde = instante(dia, hora);
  if (Number.isNaN(desde)) return { error: "Ese día o esa hora no existen." };
  const hasta = desde + horas * 60 * MINUTO;
  if (desde < ahora + 10 * MINUTO) return { error: "Tiene que empezar al menos 10 minutos después de ahora." };
  if (desde > ahora + MAX_DIAS * 24 * 60 * MINUTO) return { error: `Se puede pedir con hasta ${MAX_DIAS} días de anticipación.` };
  // Si se pisara con otro horario, el apagado de uno cortaría al otro
  const choca = [...fijos(ahora, MAX_DIAS + 2), ...ocupados].find((v) => desde < v.hasta + MARGEN && hasta > v.desde - MARGEN);
  if (choca) {
    const a = enArgentina(choca.desde);
    const b = enArgentina(choca.hasta);
    return { error: `Se cruza con otro horario: el ${a.dia} ya está prendido de ${a.hora} a ${b.hora}. Dejá 15 minutos en el medio.` };
  }
  const sello = (t) => `${enArgentina(t).dia.replaceAll("-", "")}T${enArgentina(t).hora.replace(":", "")}`;
  const local = (t) => `${enArgentina(t).dia}T${enArgentina(t).hora}:00`;
  return {
    desde,
    hasta,
    // EventBridge Scheduler los recibe en hora argentina (--schedule-expression-timezone)
    prender: { nombre: `pedido-${numero}-prender-${sello(desde)}-${sello(hasta)}`, cuando: `at(${local(desde)})` },
    apagar: { nombre: `pedido-${numero}-apagar-${sello(desde)}-${sello(hasta)}`, cuando: `at(${local(hasta)})` },
    resumen: `el ${dia.split("-").reverse().join("/")}, de ${hora} a ${enArgentina(hasta).hora} (hora argentina)`,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // NOMBRES: lo que devuelve `aws scheduler list-schedules`. Cada pedido se reconoce por el horario que lo apaga.
  const ahora = Date.now();
  const ocupados = JSON.parse(process.env.NOMBRES || "[]").map(deNombre).filter((v) => v && v.hasta > ahora);
  const numero = Number(process.env.ISSUE_NUMERO);
  if (!Number.isInteger(numero) || numero < 1) throw new Error("Falta ISSUE_NUMERO");
  const p = leerPedido(process.env.ISSUE_TEXTO ?? "", numero, ahora, ocupados);
  // «agenda» es lo que se publica para el cartel: solo horarios, sin quién los pidió
  const agenda = p.error ? ocupados : [...ocupados, { desde: p.desde, hasta: p.hasta }];
  console.log(JSON.stringify({ ...p, agenda, proximo: proximo(ahora, agenda) }));
}
