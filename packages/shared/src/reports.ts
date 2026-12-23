/**
 * Motivos de reporte que se pueden elegir. Es lo que se guarda en la base: en la app se muestran con REPORT_REASON_LABELS.
 * En la base puede haber reportes viejos con motivos que ya no están (por ejemplo, "abuso o explotación de menores",
 * que salió del menú el 11/12/2026 y se sigue tratando como un motivo de menores). Ver docs/MODERACION.md.
 */
export const REPORT_REASONS = [
  "menor de edad",
  "contenido íntimo sin consentimiento",
  "amenazas o violencia",
  "venta o drogas",
  "acoso",
  "perfil falso",
  "otro",
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

/**
 * Cómo se muestra cada motivo a quien reporta. Describen lo que se ve en la app y va contra las reglas, sin calificarlo
 * como delito: quien reporta cuenta lo que vio, y moderación decide.
 */
export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  "menor de edad": "Parece menor de 18",
  "contenido íntimo sin consentimiento": "Contenido íntimo de otra persona",
  "amenazas o violencia": "Agresiones o amenazas",
  "venta o drogas": "Ofrece ventas o servicios",
  "acoso": "Molesta o insiste",
  "perfil falso": "Perfil falso",
  "otro": "Otra cosa",
};
export const reasonLabel = (reason: string) => REPORT_REASON_LABELS[reason as ReportReason] ?? reason;

/** Motivos que ya no se pueden elegir pero pueden estar en reportes viejos. */
const LEGACY_MINOR_REASON = "abuso o explotación de menores";

/**
 * Los urgentes se revisan primero, avisan a moderación al instante y, si varias personas los reportan, ocultan el
 * perfil de la grilla hasta que alguien lo revise.
 */
export const URGENT_REASONS: readonly string[] = [
  "menor de edad",
  LEGACY_MINOR_REASON,
  "contenido íntimo sin consentimiento",
  "amenazas o violencia",
];

/**
 * Los que involucran a menores cuentan siempre, avisan a la administración general aunque tenga apagados los avisos,
 * permiten la suspensión preventiva y no muestran fotos a nadie del equipo.
 */
export const MINOR_REASONS: readonly string[] = ["menor de edad", LEGACY_MINOR_REASON];
export const isMinorReason = (reason: string) => MINOR_REASONS.includes(reason);

/** Un reporte cuenta qué pasó: sin eso, moderación no tiene con qué decidir. */
export const REPORT_DETAILS_MIN = 100;
/** Cuando puede haber alguien en peligro alcanza con poco: que nadie abandone el reporte por el texto. */
export const REPORT_DETAILS_MIN_URGENT = 20;
const SHORT_DETAILS_REASONS: readonly string[] = ["menor de edad", "amenazas o violencia"] satisfies ReportReason[];
/** Cuántos caracteres pide como mínimo cada motivo. */
export const reportDetailsMin = (reason: string) => SHORT_DETAILS_REASONS.includes(reason) ? REPORT_DETAILS_MIN_URGENT : REPORT_DETAILS_MIN;
export const REPORT_DETAILS_MAX = 1000;
