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

/**
 * El día después de cada noche de "Nadie brinda solo" (26/12 y 2/1): el grupo ya se vació y en Gente se agradece.
 * `back`: si vuelve, la fecha en que vuelve.
 */
export function festiveThanksDay(): { back: string | null } | null {
  const today = todayInArgentina();
  if (today === "2026-12-26") return { back: "el 31 de diciembre" };
  if (today === "2027-01-02") return { back: null };
  return null;
}

// Se pide una sola vez por carga de la app: el id no cambia mientras está abierta
let groupRequest: Promise<string | null> | null = null;

/** El id del grupo de Nochebuena compartida (NOCHEBUENA_GROUP_ID en el servidor), o null si no hay. */
export function useNochebuenaGroup(): string | null {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    if (!isChristmasSeason()) return;
    groupRequest ??= api<{ nochebuenaGroup?: string | null }>("/config").then((c) => c.nochebuenaGroup ?? null).catch(() => {
      groupRequest = null;
      return null;
    });
    let alive = true;
    void groupRequest.then((g) => { if (alive) setId(g); });
    return () => { alive = false; };
  }, []);
  return id;
}
