import { and, eq, inArray, isNotNull, lt, or } from "drizzle-orm";
import { aiOut, type AiOrigin } from "./aiOrigin.js";
import { db, schema } from "./db/index.js";
import { currentCell, visibleKm } from "./geo.js";
import { blockedWith, type Author } from "./lib.js";
import { autoHiddenUsers, deleteImageUnlessEvidence } from "./moderation.js";
import { isSuspended } from "./suspensionStatus.js";
import { unlistedUsers } from "./verification.js";

const { story, profile } = schema;

/** Una historia se puede ver durante 24 horas desde que se publica. */
export const STORY_TTL_MS = 24 * 60 * 60 * 1000;
/** Cuántas historias vigentes puede tener una persona a la vez. */
export const MAX_ACTIVE_STORIES = 10;
/** Cuántas personas con historias entran en una página del feed. */
export const STORY_AUTHOR_PAGE_SIZE = 20;
/** Cuántas personas con historias se traen, como mucho, para ordenarlas en memoria. Como en Gente (ver routes/nearby.ts). */
export const STORY_AUTHOR_CANDIDATES = 3000;

export type Story = typeof story.$inferSelect;

/** Una historia tal como la ve la web: la dirección se pide por ID, la clave del archivo no viaja. */
export type StoryOut = {
  id: string;
  url: string;
  thumb: string;
  ai: AiOrigin | null;
  explicit?: true;
  /** En las propias: el modelo todavía no la revisó, así que no la ve nadie más. */
  checking?: true;
  createdAt: string;
  expiresAt: string;
  /** En las propias: cuántas personas reaccionaron. */
  reactions?: number;
  /** En las de otras personas: con qué reaccioné yo. */
  myReaction?: string;
};

export type StoryPerson = Author & {
  /** Solo en el bloque propio, que va primero en el feed. */
  mine?: true;
  stories: StoryOut[];
};

export const storyImageUrl = (id: string) => `/api/stories/${id}/photo`;

export function storyOut(s: Story): StoryOut {
  return {
    id: s.id,
    url: storyImageUrl(s.id),
    thumb: `${storyImageUrl(s.id)}?s=thumb`,
    ai: aiOut(s.ai),
    ...(s.explicit && { explicit: true as const }),
    createdAt: s.createdAt.toISOString(),
    expiresAt: s.expiresAt.toISOString(),
  };
}

export const storyIsGone = (s: Pick<Story, "expiresAt" | "hiddenAt">, now = Date.now()) =>
  Boolean(s.hiddenAt) || s.expiresAt.getTime() <= now;

/**
 * Una historia se le muestra a otra persona recién cuando la revisó el modelo de fotos explícitas (o moderación): si no,
 * quien eligió taparlas podría verla destapada. Si el modelo está caído, espera: nunca sale sin revisar.
 */
export const storyIsChecked = (s: Pick<Story, "explicitCheckedAt" | "explicitReviewedAt">) =>
  Boolean(s.explicitCheckedAt || s.explicitReviewedAt);
/** Lo mismo que `storyIsChecked`, para las consultas. */
export const checkedStories = or(isNotNull(story.explicitCheckedAt), isNotNull(story.explicitReviewedAt));

type Located = Parameters<typeof visibleKm>[0];
export type StoryAuthor = Parameters<typeof currentCell>[0] & { authorId: string; latest: string };

/**
 * El orden del feed: primero las personas más cercanas y, a igual distancia, la historia más nueva. La distancia sale de
 * `visibleKm`, como en Gente: si alguna de las dos la escondió o no tiene ubicación, o la de la autora quedó vieja (ver
 * hasStaleLocation en geo.ts), no se usa y va al final. El número no sale del servidor, tampoco en el
 * cursor: con él se podría ubicar a alguien moviéndose y comparando.
 */
export function nearestFirst(me: Located, authors: StoryAuthor[]): string[] {
  const far = Number.POSITIVE_INFINITY;
  const down = (a: string, b: string) => (a < b ? 1 : a > b ? -1 : 0);
  return authors
    .map((a) => ({ id: a.authorId, latest: a.latest, km: visibleKm(me, currentCell(a)) ?? far }))
    .sort((a, b) => (a.km === b.km ? 0 : a.km - b.km) || down(a.latest, b.latest) || down(a.id, b.id))
    .map((a) => a.id);
}

/**
 * Personas que no se le muestran a quien mira: bloqueos en cualquier dirección, cuentas nuevas sin confirmar el
 * mail y perfiles que moderación ocultó por precaución (ver moderation.ts y verification.ts).
 */
export async function hiddenStoryAuthors(viewerId: string): Promise<Set<string>> {
  const [blocked, unlisted, hidden] = await Promise.all([
    blockedWith(viewerId),
    unlistedUsers(),
    autoHiddenUsers(),
  ]);
  return new Set([...blocked, ...unlisted, ...hidden]);
}

/**
 * ¿Esta persona puede ver esta historia? La propia siempre (mientras esté vigente y no oculta). La de otra,
 * solo si el modelo ya la revisó y su perfil es visible para quien mira: no está en incógnito, no está suspendida y no hay bloqueo.
 */
export async function canViewStory(viewerId: string, s: Story): Promise<boolean> {
  if (storyIsGone(s)) return false;
  if (s.authorId === viewerId) return true;
  if (!storyIsChecked(s)) return false;
  const [author] = await db.select({
    incognito: profile.incognito,
    suspendedAt: profile.suspendedAt,
    suspendedUntil: profile.suspendedUntil,
  }).from(profile).where(eq(profile.userId, s.authorId));
  if (!author || author.incognito || isSuspended(author)) return false;
  return !(await hiddenStoryAuthors(viewerId)).has(s.authorId);
}

/** Lo que se muestra de una historia citada en un mensaje privado. Sin miniatura: venció, se borró o está oculta. */
export type StoryQuote = { id: string; thumb: string | null; explicit?: true };

/** Resuelve en lote las historias citadas por una tanda de mensajes. */
export async function storyQuotes(ids: string[]): Promise<Map<string, StoryQuote>> {
  const unique = [...new Set(ids)];
  const rows = unique.length ? await db.select().from(story).where(inArray(story.id, unique)) : [];
  const live = new Map(rows.filter((s) => !storyIsGone(s)).map((s) => [s.id, s]));
  return new Map(unique.map((id) => {
    const s = live.get(id);
    return [id, s
      ? { id, thumb: storyOut(s).thumb, ...(s.explicit && { explicit: true as const }) }
      : { id, thumb: null }];
  }));
}

/**
 * Borra las historias vencidas: primero el archivo (salvo que sea prueba de un reporte) y después la fila.
 * Se llama al arrancar y cada minuto desde server.ts. Es idempotente: si el proceso se corta entre los dos pasos,
 * la próxima pasada termina el trabajo.
 */
export async function sweepExpiredStories() {
  const due = await db.select({ id: story.id, key: story.key }).from(story).where(lt(story.expiresAt, new Date()));
  for (const s of due) {
    await deleteImageUnlessEvidence(s.key);
    await db.delete(story).where(and(eq(story.id, s.id), lt(story.expiresAt, new Date())));
  }
}
