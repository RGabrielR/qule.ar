import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { db, schema } from "../db/index.js";
import { readImage } from "../storage.js";
import type { Detector } from "./nudenet.js";

const { group, groupMessage, photo, story } = schema;

/**
 * Cola de revisión de fotos explícitas. Revisa las fotos que el modelo todavía no vio: las historias vigentes, las del
 * perfil (las públicas), las de los grupos y las que se mandan en los grupos. Primero las historias, por orden de llegada:
 * no las ve nadie más hasta que pasan por acá (ver stories.ts). Después, de la más nueva a la más vieja: las que se suben
 * ahora pasan primero y las que ya estaban se revisan de a poco, con lo que sobra. Las fotos de los álbumes privados y de
 * los mensajes privados no se revisan.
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

const pendingGroups = and(isNotNull(group.photoKey), isNull(group.photoExplicit));
const pendingMessages = and(isNotNull(groupMessage.photoKey), isNull(groupMessage.photoExplicit));

type Found = { score: number | null; labels: Record<string, number> | null; explicit: boolean };
type Pending = { key: string; save: (found: Found) => Promise<unknown> };

/**
 * La próxima foto por revisar. Primero las historias. Las de los grupos van antes que las demás: son pocas, y quedan a la vista de todo el mundo en las
 * listas. Entre las de perfil y las mandadas en grupos, la más nueva.
 */
async function nextPending(): Promise<Pending | null> {
  const [s] = await db.select({ id: story.id, key: story.key }).from(story)
    .where(pendingStories).orderBy(asc(story.createdAt)).limit(1);
  if (s) {
    // Una historia que no se pudo revisar sale tapada para quien eligió taparlas: ante la duda, no se muestra de golpe
    return { key: s.key, save: ({ score, explicit }) => db.update(story)
      .set({ explicitCheckedAt: new Date(), explicitScore: score, explicit: score == null || explicit })
      .where(and(eq(story.id, s.id), isNull(story.explicitCheckedAt), isNull(story.explicitReviewedAt))) };
  }
  const [[g], [m], [p]] = await Promise.all([
    db.select({ id: group.id, key: group.photoKey }).from(group).where(pendingGroups).orderBy(desc(group.createdAt)).limit(1),
    db.select({ id: groupMessage.id, key: groupMessage.photoKey, at: groupMessage.createdAt }).from(groupMessage)
      .where(pendingMessages).orderBy(desc(groupMessage.createdAt)).limit(1),
    db.select({ id: photo.id, key: photo.key, at: photo.createdAt }).from(photo).where(pendingPhotos).orderBy(desc(photo.createdAt)).limit(1),
  ]);
  // Se compara también el archivo: si mientras tanto cambiaron la foto del grupo, la marca no es para la nueva
  if (g?.key) {
    const key = g.key;
    return { key, save: ({ explicit }) => db.update(group).set({ photoExplicit: explicit })
      .where(and(eq(group.id, g.id), eq(group.photoKey, key), isNull(group.photoExplicit))) };
  }
  if (m?.key && (!p || m.at >= p.at)) {
    return { key: m.key, save: ({ explicit }) => db.update(groupMessage).set({ photoExplicit: explicit })
      .where(and(eq(groupMessage.id, m.id), isNull(groupMessage.photoExplicit))) };
  }
  // Si moderación la revisó mientras tanto, su decisión no se pisa
  return p ? { key: p.key, save: ({ score, labels, explicit }) => db.update(photo)
    .set({ explicitCheckedAt: new Date(), explicitScore: score, explicitLabels: labels, explicit })
    .where(and(eq(photo.id, p.id), isNull(photo.explicitCheckedAt), isNull(photo.explicitReviewedAt))) } : null;
}

/** Revisa la próxima foto o historia pendiente. false si no había ninguna. */
export async function checkNext(detect: Detector, minScore = DEFAULT_MIN_SCORE): Promise<boolean> {
  const next = await nextPending();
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
  // para siempre la misma.
  await next.save({ score, labels, explicit: score != null && score >= minScore });
  return true;
}

/** Cuántas fotos e historias faltan revisar (para el log). */
export async function pendingCount(): Promise<number> {
  const n = sql<number>`count(*)::int`;
  const rows = await Promise.all([
    db.select({ n }).from(photo).where(pendingPhotos),
    db.select({ n }).from(groupMessage).where(pendingMessages),
    db.select({ n }).from(group).where(pendingGroups),
    db.select({ n }).from(story).where(pendingStories),
  ]);
  return rows.reduce((total, [row]) => total + (row?.n ?? 0), 0);
}

export type QueueOptions = { detect: Detector; perMinute: number; minScore?: number; signal?: AbortSignal };

/**
 * Revisa fotos hasta que `signal` se corte. Entre foto y foto espera lo necesario para no pasar de `perMinute`;
 * sin nada pendiente, vuelve a mirar cada tanto (tres consultas chicas, cada una con su índice).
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
