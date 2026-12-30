import type { GroupMessage } from "../../api";

/** Qué pasa si salgo y quiero volver, para la confirmación de salida. */
export function comebackText(group: { openToAll?: boolean | null; openedAt?: string | null }) {
  if (!group.openToAll) return "Para volver vas a tener que pedir ingreso de nuevo.";
  return group.openedAt
    ? "Es un grupo abierto: podés volver cuando quieras, pero vas a ver los mensajes solo desde que se abrió."
    : "Es un grupo abierto: podés volver cuando quieras.";
}

/**
 * Antes de qué mensaje va el aviso de que el grupo se abrió: su posición en la lista, o el largo si va al final.
 * Null si no hay nada que avisar, o si la apertura cae en una página del historial que todavía no se cargó.
 */
export function openingPosition(
  messages: Pick<GroupMessage, "scheduledAt">[], openedAt: string | null | undefined,
  { hasMore, hasNewer }: { hasMore: boolean; hasNewer: boolean },
): number | null {
  if (!openedAt) return null;
  const next = messages.findIndex((m) => m.scheduledAt >= openedAt);
  if (next === 0 && hasMore) return null;
  if (next === -1) return hasNewer ? null : messages.length;
  return next;
}
