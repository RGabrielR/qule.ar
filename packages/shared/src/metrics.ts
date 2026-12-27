// Los números de la app (ver apps/api/src/metrics.ts y docs/NUMEROS.md). Siempre sumados: nunca una persona.

/** Lo que alguien puede hacer en su primera semana, y que comparamos con quién sigue viniendo. */
export const FIRST_WEEK_STEPS = ["photo", "toque", "group", "wrote", "answered"] as const;
export type FirstWeekStep = (typeof FIRST_WEEK_STEPS)[number];

/** Una parte de un total. null: el total es tan chico que no se muestra (ver MIN_GROUP). */
export type Share = { n: number; of: number } | null;

export type ActivePeople = { day: number; week: number; month: number; signups: number };

export type MetricsData = {
  active: ActivePeople;
  /** De quienes crearon la cuenta hace entre 1 y 5 semanas, cuántas llegaron a cada paso en su primera semana. */
  funnel: { step: "confirmed" | "profile" | FirstWeekStep; share: Share }[];
  /** Quienes siguieron viniendo después de la primera semana, según lo que hicieron en ella. */
  stays: { step: FirstWeekStep; did: Share; didNot: Share }[];
  /** Quienes hace más de 14 días que no entran: qué les había pasado con los mensajes en la primera semana. */
  left: { total: number; talked: Share; unanswered: Share; unreplied: Share; silent: Share };
  /** Por semana de alta, cuántas volvieron pasados 1, 7 y 30 días. null también si todavía no pasó el tiempo. */
  weeks: { from: string; profiles: number; d1: Share; d7: Share; d30: Share }[];
};

export type MetricsResponse = { day: string; data: MetricsData; previous: { day: string; active: ActivePeople } | null } | { day: null };

/** Una acción de la app y cuántas veces (no personas) tuvo problemas. Ver apps/api/src/trips.ts. */
export type Trip = { route: string; total: number; rejected: number; limited: number; failed: number; slow: number };
