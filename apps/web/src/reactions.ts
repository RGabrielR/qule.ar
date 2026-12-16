/** Las reacciones de qule.ar: sirven para los toques y para reaccionar a mensajes. Los íconos están en public/reacciones. */
export const REACTIONS = [
  { kind: "hola", label: "Hola" },
  { kind: "fuego", label: "Fuego" },
  { kind: "rayo", label: "Rayo" },
  { kind: "lengua", label: "Lengua" },
  { kind: "ojitos", label: "Te miro" },
  { kind: "ganas", label: "Con ganas" },
  { kind: "durazno", label: "Durazno" },
  { kind: "corazon", label: "Corazón" },
  { kind: "enamorado", label: "Enamorado" },
] as const;

/** Para reaccionar a mensajes: los mismos, más la risa (que no se manda como toque). */
export const MESSAGE_REACTIONS = [...REACTIONS, { kind: "risa", label: "Jaja" }] as const;

/** Ya no se pueden elegir, pero quedan en mensajes y toques viejos. */
const RETIRED_REACTIONS = [{ kind: "chispa", label: "Chispa" }, { kind: "gotas", label: "Gotitas" }] as const;

export type ReactionKind = (typeof REACTIONS)[number]["kind"];
export type ReactionSummary = { kind: string; by: string[] };

export const reactionSrc = (kind: string) => `/reacciones/${kind}.svg`;
export const reactionLabel = (kind: string) => [...MESSAGE_REACTIONS, ...RETIRED_REACTIONS].find((r) => r.kind === kind)?.label ?? kind;
