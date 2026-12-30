// Sección para devs: las sugerencias del buzón que el equipo revisó y pasó a devs (ver suggestions.ts).
//
// - Acá nunca llega el texto sin revisar: puede tener datos personales, y quien programa puede leerlo con un agente de IA.
// - Quien toma una queda como responsable. El link (/devs/:id) va en la descripción del PR y lo abre solo el equipo.
// - El agente entra con una clave que la persona autoriza desde la app, con su sesión, y que dura un día. Solo sirve para
//   esto (ver routes/devs.ts) y deja de andar antes si a la persona le sacan el permiso o la suspenden.
import { createHash } from "node:crypto";
import { and, asc, desc, eq, gt, isNotNull, isNull, or } from "drizzle-orm";
import { db, schema } from "./db/index.js";

const { devKey, profile, suggestion, user } = schema;

export const DEV_KEY_HOURS = 24;
const DONE_LISTED = 20;

const fields = {
  id: suggestion.id, kind: suggestion.kind, title: suggestion.title, body: suggestion.body, createdAt: suggestion.createdAt,
  doneAt: suggestion.doneAt, assigneeId: suggestion.assigneeId, assignee: profile.displayName,
};
const query = () => db.select(fields).from(suggestion).leftJoin(profile, eq(profile.userId, suggestion.assigneeId));
type Row = Awaited<ReturnType<typeof query>>[number];

/** Sin el id de la cuenta: alcanza con el nombre y con saber si es la tuya. */
const out = (me: string) => ({ assigneeId, assignee, ...s }: Row) => ({
  ...s, mine: assigneeId === me, assignee: assigneeId ? assignee ?? "Cuenta sin perfil" : null,
});

/** Las que están para hacer o en curso (primero las que se pasaron antes) y las últimas terminadas. */
export async function listDevSuggestions(me: string) {
  const [open, done] = await Promise.all([
    query().where(and(isNotNull(suggestion.devAt), isNull(suggestion.doneAt))).orderBy(asc(suggestion.devAt), asc(suggestion.id)),
    query().where(isNotNull(suggestion.doneAt)).orderBy(desc(suggestion.doneAt)).limit(DONE_LISTED),
  ]);
  return { open: open.map(out(me)), done: done.map(out(me)) };
}

export async function getDevSuggestion(id: string, me: string) {
  const [row] = await query().where(and(eq(suggestion.id, id), isNotNull(suggestion.devAt)));
  return row ? out(me)(row) : null;
}

/** Se la asigna. false si no está o ya la tiene otra persona. */
export async function takeSuggestion(id: string, me: string) {
  const rows = await db.update(suggestion).set({ assigneeId: me })
    .where(and(eq(suggestion.id, id), isNotNull(suggestion.devAt), isNull(suggestion.doneAt), or(isNull(suggestion.assigneeId), eq(suggestion.assigneeId, me))))
    .returning({ id: suggestion.id });
  return rows.length > 0;
}

/** La deja libre de nuevo, también si ya estaba hecha. La propia; quien maneja el buzón (any), cualquiera. */
export const releaseSuggestion = (id: string, me: string, any: boolean) => change(id, me, any, { assigneeId: null, doneAt: null });

/** La marca como hecha, con el mismo criterio. */
export const finishSuggestion = (id: string, me: string, any: boolean) => change(id, me, any, { doneAt: new Date() });

async function change(id: string, me: string, any: boolean, set: { assigneeId?: null; doneAt: Date | null }) {
  const rows = await db.update(suggestion).set(set)
    .where(and(eq(suggestion.id, id), isNotNull(suggestion.devAt), any ? undefined : eq(suggestion.assigneeId, me)))
    .returning({ id: suggestion.id });
  return rows.length > 0;
}

/** La borra (por ejemplo, si se escapó un dato personal). Los links que la nombran dejan de andar. */
export async function deleteDevSuggestion(id: string) {
  const rows = await db.delete(suggestion).where(and(eq(suggestion.id, id), isNotNull(suggestion.devAt))).returning({ id: suggestion.id });
  return rows.length > 0;
}

const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");

/**
 * Autoriza por un día al agente de esta persona, y corta el acceso que tuviera antes. La clave la inventa el comando y
 * nunca sale de esa compu: acá solo llega su hash, en el link que abre la persona. null si ese link ya se usó.
 */
export async function authorizeDevKey(userId: string, hash: string) {
  const [used] = await db.select({ hash: devKey.hash }).from(devKey).where(eq(devKey.hash, hash));
  if (used) return null;
  const now = new Date();
  const values = { hash, createdAt: now, expiresAt: new Date(now.getTime() + DEV_KEY_HOURS * 3_600_000) };
  await db.insert(devKey).values({ userId, ...values }).onConflictDoUpdate({ target: devKey.userId, set: values });
  return values.expiresAt;
}

export const deleteDevKey = (userId: string) => db.delete(devKey).where(eq(devKey.userId, userId));

/** Cuándo vence la clave de esta persona. null si no tiene una que ande. */
export async function devKeyExpiry(userId: string) {
  const [row] = await db.select({ expiresAt: devKey.expiresAt }).from(devKey).where(and(eq(devKey.userId, userId), gt(devKey.expiresAt, new Date())));
  return row?.expiresAt ?? null;
}

/** De quién es una clave vigente, con su perfil para ver si está suspendida. */
export async function userForDevKey(key: string) {
  const [row] = await db.select({ user, profile }).from(devKey)
    .innerJoin(user, eq(user.id, devKey.userId))
    .leftJoin(profile, eq(profile.userId, devKey.userId))
    .where(and(eq(devKey.hash, hashKey(key)), gt(devKey.expiresAt, new Date())));
  return row ?? null;
}
