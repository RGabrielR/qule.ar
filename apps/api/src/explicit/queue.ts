import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "../db/index.js";
import { readImage } from "../storage.js";
import type { Detector } from "./nudenet.js";

const { photo, story } = schema;

/**
 * Cola de revisión de fotos explícitas. Revisa las fotos del perfil (las públicas) y las historias vigentes que el
 * modelo todavía no vio. Primero las historias, por orden de llegada: no las ve nadie más hasta que pasan por acá (ver
 * stories.ts). Después las fotos, de la más nueva a la más vieja: las que ya estaban se revisan de a poco, con lo que sobra. Las fotos de los álbumes privados y de los mensajes no se revisan.
 *
 * Límite de trabajo: como mucho `perMinute` fotos por minuto, de a una, con un hilo. La primera pasada sobre las
 * fotos que ya existen tarda, pero no carga el servidor (lo pidió la discusión #255).
 */
export const pendingPhotos = and(
  isNull(photo.explicitCheckedAt),
  isNull(photo.explicitReviewedAt),
  eq(photo.isPrivate, false),
  eq(photo.kind, "photo"),
);

/** Historias vigentes que el modelo todavía no revisó. Las vencidas las borra el barrido de historias. */
export const pendingStories = and(
  isNull(story.explicitCheckedAt),
  isNull(story.explicitReviewedAt),
  sql`${story.expiresAt} > now()`,
);

/** Puntaje mínimo para marcar una foto. Más alto: menos fotos marcadas de más, pero se escapan más. */
export const DEFAULT_MIN_SCORE = 0.5;

/** Revisa la próxima foto o historia pendiente. false si no había ninguna. */
export async function checkNext(detect: Detector, minScore = DEFAULT_MIN_SCORE): Promise<boolean> {
  const [nextStory] = await db.select({ id: story.id, key: story.key }).from(story)
    .where(pendingStories).orderBy(asc(story.createdAt)).limit(1);
  const [nextPhoto] = nextStory ? [] : await db.select({ id: photo.id, key: photo.key }).from(photo)
    .where(pendingPhotos).orderBy(desc(photo.createdAt)).limit(1);
  const next = nextStory ? { table: "story" as const, ...nextStory }
    : nextPhoto ? { table: "photo" as const, ...nextPhoto } : null;
  if (!next) return false;
  let score: number | null = null;
  let labels: Record<string, number> | null = null;
  try {
    const image = await readImage(next.key);
    if (image) {
      const found = await detect(image);
      score = found.score;
      labels = found.labels ?? null;
    }
  } catch (e) {
    console.error("Fotos explícitas: no se pudo revisar una foto", e);
  }
  // Si no se pudo leer o revisar, queda revisada sin marca (score null): mejor una foto sin tapar que reintentar
  // para siempre la misma. Si moderación la revisó mientras tanto, su decisión no se pisa.
  const values = { explicitCheckedAt: new Date(), explicitScore: score, explicit: score != null && score >= minScore };
  if (next.table === "photo") {
    await db.update(photo).set({ ...values, explicitLabels: labels })
      .where(and(eq(photo.id, next.id), isNull(photo.explicitCheckedAt), isNull(photo.explicitReviewedAt)));
  } else {
    // Una historia que no se pudo revisar sale tapada para quien eligió taparlas: ante la duda, no se muestra de golpe.
    await db.update(story).set({ ...values, explicit: score == null || values.explicit })
      .where(and(eq(story.id, next.id), isNull(story.explicitCheckedAt), isNull(story.explicitReviewedAt)));
  }
  return true;
}

/** Cuántas fotos e historias faltan revisar (para el log). */
export async function pendingCount(): Promise<number> {
  const [[photos], [stories]] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int` }).from(photo).where(pendingPhotos),
    db.select({ n: sql<number>`count(*)::int` }).from(story).where(pendingStories),
  ]);
  return (photos?.n ?? 0) + (stories?.n ?? 0);
}

export type QueueOptions = { detect: Detector; perMinute: number; minScore?: number; signal?: AbortSignal };

/**
 * Revisa fotos hasta que `signal` se corte. Entre foto y foto espera lo necesario para no pasar de `perMinute`;
 * sin nada pendiente, vuelve a mirar cada tanto (una consulta chica, con su índice).
 */
export async function runQueue({ detect, perMinute, minScore, signal }: QueueOptions) {
  const gap = 60_000 / Math.max(1, perMinute);
  const idle = Math.max(gap, 1_000);
  // El tope se mide en el modelo mismo, no en la vuelta del bucle: entre el inicio de la vuelta y el modelo hay una
  // consulta a la base que tarda distinto cada vez, y medirlo antes dejaba pasar dos fotos con menos de `gap`.
  let lastDetect = -Infinity;
  const throttled: Detector = async (image) => {
    const wait = lastDetect + gap - Date.now();
    if (wait > 0) await sleep(wait, signal);
    lastDetect = Date.now();
    return detect(image);
  };
  let done = 0;
  while (!signal?.aborted) {
    const started = Date.now();
    const did = await checkNext(throttled, minScore).catch((e) => {
      console.error("Fotos explícitas: error en la cola", e);
      return false;
    });
    if (did && ++done % 500 === 0) console.log(`Fotos explícitas: ${done} revisadas, faltan ${await pendingCount().catch(() => "?")}`);
    await sleep(did ? Math.max(0, gap - (Date.now() - started)) : idle, signal);
  }
}

/**
 * Espera `ms`, o hasta que se corte `signal`. La escucha de "abort" se saca al vencer la espera: la cola corre todo el
 * día con el mismo `signal`, y si quedaran colgadas se acumularían (Node avisa con MaxListenersExceededWarning).
 */
export const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve) => {
  if (signal?.aborted) return resolve();
  const onAbort = () => { clearTimeout(t); resolve(); };
  const t = setTimeout(() => { signal?.removeEventListener("abort", onAbort); resolve(); }, ms);
  signal?.addEventListener("abort", onAbort, { once: true });
});
