import { readFileSync } from "node:fs";
import { z } from "zod";

/**
 * Configuración privada de moderación.
 *
 * El código público trae valores por defecto razonables para los umbrales y las señales automáticas (ver
 * docs/MODERACION.md). Cada instancia puede ajustarlos con un archivo JSON que no está en el repositorio: si las reglas
 * exactas fueran públicas, sería fácil esquivarlas. La ruta va en MODERATION_CONFIG. Sin esa variable, se usan los
 * valores por defecto.
 *
 * - Los umbrales que vienen en el archivo reemplazan a los de por defecto.
 * - Los patrones se SUMAN a los del código: nunca los sacan. Son expresiones regulares que se comparan con el texto en
 *   minúsculas y sin tildes.
 *
 * Si el archivo no se puede leer o no es válido, la app no arranca: mejor enterarse en el despliegue que moderar con
 * reglas que no son las que creemos. Al arrancar se registra cuántos valores se cargaron, nunca cuáles.
 *
 * Ejemplo en docs/moderacion-config.example.json.
 */

const positiveInt = z.number().int().positive();
const positive = z.number().positive();
const pattern = z.string().min(1).refine((source) => {
  try {
    new RegExp(source);
    return true;
  } catch {
    return false;
  }
}, "Expresión regular inválida");

const schema = z.object({
  thresholds: z.object({
    autoHideReporters: positiveInt,
    autoSuspendReporters: positiveInt,
    autoSuspendDays: positiveInt,
    autoSuspendGraceHours: positive,
    autoSuspendReporterMinAgeHours: positive,
    groupPhotoReporters: positiveInt,
    groupPhotoReporterMinAgeHours: positive,
    reportSpamTargets: positiveInt,
    reportSpamWindowMinutes: positive,
    dismissedMinResolved: positiveInt,
    dismissedRatio: z.number().gt(0).lte(1),
    noActionMinReports: positiveInt,
    pileOnWindowHours: positive,
    pileOnReporters: positiveInt,
    newAccountDays: positive,
    signupClusterMinutes: positive,
    explicitMinScore: z.number().gt(0).lt(1),
  }).partial().strict().default({}),
  patterns: z.object({
    /** Señales de menores en perfiles y grupos: crean una alerta urgente y no dejan crear el grupo. */
    minorSignals: z.array(pattern),
    /** Nombres y descripciones de grupos para vender o comprar. */
    groupSale: z.array(pattern),
    /** Nombres y descripciones de grupos de masajes, acompañantes o servicios sexuales. */
    groupServices: z.array(pattern),
    /** Convocatorias a sexo donde otras personas lo pueden ver sin querer. */
    groupPublicSex: z.array(pattern),
    /** Formas de llevar gente a Telegram o Zangi: en nombres y descripciones de grupos y en sus mensajes. */
    offPlatform: z.array(pattern),
  }).partial().strict().default({}),
}).strict();

export type ModerationConfig = z.infer<typeof schema>;

/** Lee y valida el archivo. Exportada para las pruebas. */
export function parseModerationConfig(json: string): ModerationConfig {
  const parsed = schema.safeParse(JSON.parse(json));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`Configuración de moderación inválida en «${issue.path.join(".")}»: ${issue.message}`);
  }
  return parsed.data;
}

function load(): ModerationConfig {
  const file = process.env.MODERATION_CONFIG;
  if (!file) return parseModerationConfig("{}");
  const config = parseModerationConfig(readFileSync(file, "utf8"));
  const patterns = Object.values(config.patterns).reduce((n, list) => n + (list?.length ?? 0), 0);
  console.log(`Moderación: configuración privada cargada (${Object.keys(config.thresholds).length} umbrales, ${patterns} patrones)`);
  return config;
}

export const moderationConfig = load();

/** Un umbral: el del archivo si está, o el de por defecto. */
export const threshold = <K extends keyof ModerationConfig["thresholds"]>(key: K, fallback: number): number =>
  moderationConfig.thresholds[key] ?? fallback;

/** Los patrones extra de un tipo, ya compilados. */
export const extraPatterns = (key: keyof ModerationConfig["patterns"]): { re: RegExp }[] =>
  (moderationConfig.patterns[key] ?? []).map((source) => ({ re: new RegExp(source) }));
