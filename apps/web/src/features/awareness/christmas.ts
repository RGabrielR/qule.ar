import { useEffect, useState } from "react";
import { api } from "../../api";

/** La fecha de hoy en Argentina, como AAAA-MM-DD (en-CA la da así). */
export function todayInArgentina() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
}

/** Del 20 de diciembre al 6 de enero (Reyes), en hora de Argentina: el gorro en la "q" (el 31 y el 1, una galera) y los colores del grupo. */
export function isChristmasSeason() {
  const [, month, day] = todayInArgentina().split("-").map(Number);
  return (month === 12 && day >= 20) || (month === 1 && day <= 6);
}

/** Nochebuena y Navidad: los dos días del aviso "Nadie brinda solo". */
export function isNochebuena() {
  const [, month, day] = todayInArgentina().split("-").map(Number);
  return month === 12 && (day === 24 || day === 25);
}

/** Fin de año: el 31 de diciembre y el 1 de enero. La galera, la lluvia de estrellitas y sus reacciones. */
export function isNewYear() {
  const [, month, day] = todayInArgentina().split("-").map(Number);
  return (month === 12 && day === 31) || (month === 1 && day === 1);
}

/** Cuándo vuelve a abrir el grupo: la misma hora que OPENINGS en el API (openEntry.ts). Antes no lo ve nadie. */
const NEW_YEAR_OPENS = Date.parse("2026-12-31T12:00:00-03:00");

/** El aviso de Año Nuevo en Gente: desde que el grupo abre, el 31 a las 12, hasta que termina el 1. */
export function isNewYearNotice() {
  return isNewYear() && Date.now() >= NEW_YEAR_OPENS;
}

// Se pide una sola vez por carga de la app: el id no cambia mientras está abierta
let groupRequest: Promise<string | null> | null = null;
// Ya resuelto, para que al volver a Gente el aviso esté desde el primer dibujo y no empuje la grilla
let knownGroup: string | null = null;

/** El id del grupo de Nochebuena compartida (NOCHEBUENA_GROUP_ID en el servidor), o null si no hay. */
export function useNochebuenaGroup(): string | null {
  const [id, setId] = useState(() => (isChristmasSeason() ? knownGroup : null));
  useEffect(() => {
    if (!isChristmasSeason()) return;
    groupRequest ??= api<{ nochebuenaGroup?: string | null }>("/config").then((c) => (knownGroup = c.nochebuenaGroup ?? null)).catch(() => {
      groupRequest = null;
      return null;
    });
    let alive = true;
    void groupRequest.then((g) => { if (alive) setId(g); });
    return () => { alive = false; };
  }, []);
  return id;
}
