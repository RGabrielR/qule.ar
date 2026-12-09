/** Motivos de reporte que se pueden elegir. En la base puede haber reportes viejos con motivos que ya no están. Ver docs/MODERACION.md. */
export const REPORT_REASONS = [
  "menor de edad",
  "abuso o explotación de menores",
  "contenido íntimo sin consentimiento",
  "amenazas o violencia",
  "venta o drogas",
  "acoso",
  "perfil falso",
  "otro",
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

/**
 * Los urgentes se revisan primero, avisan a moderación al instante y, si varias personas los reportan, ocultan el
 * perfil de la grilla hasta que alguien lo revise.
 */
export const URGENT_REASONS: readonly string[] = [
  "menor de edad",
  "abuso o explotación de menores",
  "contenido íntimo sin consentimiento",
  "amenazas o violencia",
] satisfies ReportReason[];

/**
 * Los que involucran a menores cuentan siempre, avisan a la administración general aunque tenga apagados los avisos,
 * permiten la suspensión preventiva y no muestran fotos a nadie del equipo.
 */
export const MINOR_REASONS: readonly string[] = ["menor de edad", "abuso o explotación de menores"] satisfies ReportReason[];
export const isMinorReason = (reason: string) => MINOR_REASONS.includes(reason);

/** Un reporte cuenta qué pasó: sin eso, moderación no tiene con qué decidir. */
export const REPORT_DETAILS_MIN = 100;
export const REPORT_DETAILS_MAX = 1000;
