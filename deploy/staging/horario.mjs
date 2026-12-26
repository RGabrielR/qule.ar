// Cuándo está prendido el entorno de prueba. Lo usan el cartel (cartel.mjs) y los pedidos (pedido.mjs).
// Si cambiás HORARIO, cambiá también «Prender» y «Apagar» en aws.yml: horario.test.mjs controla que coincidan.
// Días como en ISO: 1 es lunes y 7 es domingo. Argentina no cambia la hora, siempre es UTC-3.
export const HORARIO = { dias: [1, 2, 3, 4, 5], desde: "18:00", hasta: "21:00" };

const MINUTO = 60_000;
const DIA = 24 * 60 * MINUTO;
const ARGENTINA = -3 * 60 * MINUTO;

/** "2026-12-23" y "18:00" (hora argentina) al instante en milisegundos. NaN si no existe. */
export function instante(dia, hora) {
  const t = Date.parse(`${dia}T${hora}:00Z`);
  // Date.parse acepta 2026-02-30 y lo corre a marzo
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 16) !== `${dia}T${hora}`) return NaN;
  return t - ARGENTINA;
}

/** El instante escrito en hora argentina: { dia: "2026-12-23", hora: "18:00", semana: 3 }. */
export function enArgentina(t) {
  const d = new Date(t + ARGENTINA);
  return { dia: d.toISOString().slice(0, 10), hora: d.toISOString().slice(11, 16), semana: d.getUTCDay() || 7 };
}

/** Los horarios fijos que todavía no terminaron, de hoy a los próximos `dias` días. */
export function fijos(ahora, dias = 8) {
  const lista = [];
  for (let i = 0; i < dias; i++) {
    const { dia, semana } = enArgentina(ahora + i * DIA);
    if (!HORARIO.dias.includes(semana)) continue;
    const v = { desde: instante(dia, HORARIO.desde), hasta: instante(dia, HORARIO.hasta) };
    if (v.hasta > ahora) lista.push(v);
  }
  return lista;
}

/** El horario en curso o, si no hay, el próximo. `pedidos` son las pruebas aprobadas, con el mismo formato. */
export function proximo(ahora, pedidos = []) {
  const [v] = [...fijos(ahora), ...pedidos].filter((x) => x.hasta > ahora).sort((a, b) => a.desde - b.desde);
  return { ...v, abierto: v.desde <= ahora };
}
