import { useEffect, useState } from "react";
import { api } from "../../api";

/** La fecha de hoy en Argentina, como AAAA-MM-DD (en-CA la da así). */
export function todayInArgentina() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
}

/** Del 20 de diciembre al 6 de enero (Reyes), en hora de Argentina: el gorro en la "q" y los colores del grupo. */
export function isChristmasSeason() {
  const [, month, day] = todayInArgentina().split("-").map(Number);
  return (month === 12 && day >= 20) || (month === 1 && day <= 6);
}

/** Nochebuena y Navidad: los dos días del aviso "Nadie brinda solo". */
export function isNochebuena() {
  const [, month, day] = todayInArgentina().split("-").map(Number);
  return month === 12 && (day === 24 || day === 25);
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
