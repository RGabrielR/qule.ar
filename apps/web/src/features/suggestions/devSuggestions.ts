import type { SuggestionKind } from "@mortero/shared/suggestions";

/** Una sugerencia revisada por el equipo y pasada a devs, como la manda la API (ver apps/api/src/devs.ts). */
export type DevSuggestion = {
  id: string;
  kind: SuggestionKind;
  title: string;
  body: string;
  createdAt: string;
  doneAt: string | null;
  /** Nombre de quien la está haciendo. null: está libre. */
  assignee: string | null;
  mine: boolean;
};

export function stateLabel(s: DevSuggestion) {
  if (s.doneAt) return s.assignee ? `Hecha por ${s.mine ? "vos" : s.assignee}` : "Hecha";
  if (s.mine) return "La estás haciendo vos";
  return s.assignee ? `La está haciendo ${s.assignee}` : "Libre";
}

/** La línea que va en la descripción del PR. No cuenta nada: el link lo abre solo el equipo. */
export const prLine = (id: string) => `Sugerencia: ${window.location.origin}/devs/${id}`;

/** "jueves, 14:30": hasta cuándo dura el acceso del agente. */
export const accessUntil = (iso: string) => new Date(iso).toLocaleString("es-AR", { weekday: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** El código que muestra la terminal para ese link (igual que en scripts/sugerencias.mjs). */
export const accessCode = (hash: string) => `${hash.slice(0, 4)}-${hash.slice(4, 8)}`.toUpperCase();
