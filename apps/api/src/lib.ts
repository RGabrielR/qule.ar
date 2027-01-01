import { isSuspended } from "./suspensionStatus.js";
import { and, asc, eq, inArray, or } from "drizzle-orm";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { aiOut, type AiOrigin } from "./aiOrigin.js";
import { auth, type AuthUser } from "./auth.js";
import { db, schema } from "./db/index.js";

import { isOnline } from "./shared.js";
import { needsEmailVerification } from "./verification.js";

const { profile, photo, block } = schema;

export type Profile = typeof profile.$inferSelect;
export type AppEnv = { Variables: { user: AuthUser; profile: Profile | null } };

/** Exige sesión. Deja `user` y `profile` (puede ser null si falta completar el perfil). */
export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  const s = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!s) throw new HTTPException(401, { message: "Tenés que iniciar sesión" });
  if (needsEmailVerification(s.user)) {
    // Conservamos la sesión para confirmar el mail y el acceso al borrado de la propia cuenta.
    if (c.req.path !== "/api/me" || !["GET", "DELETE"].includes(c.req.method)) {
      throw new HTTPException(403, { message: "Confirmá tu mail primero" });
    }
    if (c.req.method === "GET") {
      c.set("user", s.user);
      c.set("profile", null);
      return next();
    }
  }
  const [p] = await db.select().from(profile).where(eq(profile.userId, s.user.id));
  // Cuenta suspendida: solo puede ver su estado (GET /api/me), borrar su cuenta (DELETE /api/me) y pedir que
  // se revise la suspensión (/api/appeal, ver routes/appeals.ts)
  const allowed = (c.req.path === "/api/me" && ["GET", "DELETE"].includes(c.req.method)) || c.req.path === "/api/appeal" || c.req.path.startsWith("/api/appeal/");
  const suspended = isSuspended(p);
  if (suspended && !allowed) {
    throw new HTTPException(403, { message: "Tu cuenta está suspendida" });
  }
  c.set("user", s.user);
  c.set("profile", p?.suspendedAt && !suspended ? { ...p, suspendedAt: null, suspendedUntil: null, suspendReason: null, suspendedBy: null } : p ?? null);
  await next();
});

/** Exige además que el perfil esté completo (fecha de nacimiento y nombre). */
export const requireProfile = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.get("profile")) throw new HTTPException(403, { message: "Completá tu perfil primero" });
  await next();
});

export function ageFrom(birthdate: string, now = new Date()): number {
  const [y, m, d] = birthdate.split("-").map(Number);
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age--;
  return age;
}

export const imageUrl = (key: string | null | undefined) => (key ? `/api/files/${key}` : null);
/** Versión chica (480 px) para grillas, avatares y listas: carga mucho más rápido. */
export const thumbUrl = (key: string | null | undefined) => (key ? `/api/files/${key}?s=thumb` : null);

/** Una foto o video del perfil/álbum, tal como lo ve la web. */
export const mediaOut = (x: { key: string; kind: string; posterKey: string | null; seconds: number | null; ai?: string | null }) => ({
  url: imageUrl(x.key)!,
  kind: x.kind === "video" ? ("video" as const) : ("photo" as const),
  // Miniatura: de las fotos, la versión chica; de los videos, el fotograma
  thumb: thumbUrl(x.kind === "video" ? x.posterKey : x.key),
  seconds: x.seconds ?? null,
  // Hecha con IA según sus metadatos ("generated" o "edited"); null si no trae señal
  ai: aiOut(x.ai),
});

/**
 * explicit: la foto principal está marcada como explícita (ver src/explicit/). Va solo cuando es true. Cada cliente
 * decide si taparla según la configuración de quien mira (hideExplicit), así sirve también para lo que se manda a
 * todo un grupo en vivo. `photoAi` solo viaja si la foto principal está hecha con IA.
 */
export type Author = { id: string; name: string; handle?: string; age: number | null; photo: string | null; explicit?: true; photoAi?: AiOrigin };

/** Primera foto pública por persona: la clave, si está marcada como explícita (ver src/explicit/) y si está hecha con IA. */
export async function firstPublicPhotos(ids: string[]): Promise<Map<string, { key: string; explicit: boolean; ai: AiOrigin | null }>> {
  if (!ids.length) return new Map();
  const photos = await db.selectDistinctOn([photo.userId], { userId: photo.userId, key: photo.key, explicit: photo.explicit, ai: photo.ai }).from(photo)
    .where(and(inArray(photo.userId, ids), eq(photo.isPrivate, false)))
    .orderBy(asc(photo.userId), asc(photo.position));
  return new Map(photos.map((p) => [p.userId, { key: p.key, explicit: p.explicit, ai: aiOut(p.ai) }]));
}

/** Clave de la primera foto pública, por persona. */
export async function firstPublicPhotoKeys(ids: string[]): Promise<Map<string, string>> {
  return new Map([...await firstPublicPhotos(ids)].map(([id, p]) => [id, p.key]));
}

/**
 * ¿Tapar esta foto para quien la mira? Solo si está marcada como explícita, quien mira eligió taparlas y no es suya.
 * La marca no se usa para nada más: ni para ordenar, ni para filtrar, ni en moderación.
 */
export const blurFor = (viewer: { userId: string; hideExplicit: boolean }, ownerId: string, explicit: boolean) =>
  explicit && viewer.hideExplicit && viewer.userId !== ownerId;

/**
 * Los links de un mensaje se pueden tocar solo si la cuenta que lo mandó tenía más de 24 horas en ese momento.
 * Frena a las cuentas recién creadas (bots) que entran a mandar links a todo el mundo. Vale para el chat privado y
 * para los grupos, incluido el general.
 */
export const LINKS_MIN_ACCOUNT_AGE_MS = 24 * 60 * 60 * 1000;
export const canOpenLinks = (sentAt: Date, accountCreatedAt: Date) =>
  sentAt.getTime() - accountCreatedAt.getTime() >= LINKS_MIN_ACCOUNT_AGE_MS;

/**
 * Si no se le puede escribir a alguien porque su cuenta está suspendida. A quien le escribe se le dice solo que el
 * perfil no está disponible, igual que en el perfil: nunca que está suspendido.
 */
export async function isUnavailable(userId: string) {
  const [p] = await db.select({ suspendedAt: profile.suspendedAt, suspendedUntil: profile.suspendedUntil })
    .from(profile).where(eq(profile.userId, userId));
  return !p || isSuspended(p);
}

/**
 * Nombre, edad y foto principal (pública) de varios usuarios. La edad va null si la persona eligió no mostrarla,
 * salvo con `realAge` (solo moderación: ante un reporte por menor de edad, la edad declarada es clave para decidir).
 * Con `handle` viene también su usuario único, si eligió uno.
 */
export async function authorsFor(ids: string[], options: { presence?: boolean; realAge?: boolean; handle?: boolean } = {}): Promise<Map<string, Author>> {
  const unique = [...new Set(ids)];
  const map = new Map<string, Author>();
  if (!unique.length) return map;
  const [profiles, firstPhoto] = await Promise.all([
    db.select({
      userId: profile.userId, displayName: profile.displayName, birthdate: profile.birthdate, showAge: profile.showAge,
      ...(options.handle && { handle: profile.handle }),
      ...(options.presence && { incognito: profile.incognito, suspendedAt: profile.suspendedAt, suspendedUntil: profile.suspendedUntil, lastSeenAt: profile.lastSeenAt }),
    })
      .from(profile).where(inArray(profile.userId, unique)),
    firstPublicPhotos(unique),
  ]);
  for (const p of profiles) {
    let presence: "online" | "recent" | undefined;
    if (options.presence && p.incognito === false && !isSuspended(p) && p.lastSeenAt) {
      if (isOnline(p.userId)) presence = "online";
      else if (Date.now() - p.lastSeenAt.getTime() < 15 * 60_000) presence = "recent";
    }
    map.set(p.userId, {
      ...(presence && { presence }),
      id: p.userId,
      name: p.displayName,
      ...(p.handle && { handle: p.handle }),
      age: p.showAge || options.realAge ? ageFrom(p.birthdate) : null,
      photo: thumbUrl(firstPhoto.get(p.userId)?.key),
      ...(firstPhoto.get(p.userId)?.explicit && { explicit: true as const }),
      ...(firstPhoto.get(p.userId)?.ai && { photoAi: firstPhoto.get(p.userId)!.ai! }),
    });
  }
  return map;
}

/** Todos los usuarios con los que hay un bloqueo, en cualquier dirección. */
export async function blockedWith(userId: string): Promise<Set<string>> {
  const rows = await db
    .select()
    .from(block)
    .where(or(eq(block.blockerId, userId), eq(block.blockedId, userId)));
  return new Set(rows.map((r) => (r.blockerId === userId ? r.blockedId : r.blockerId)));
}

export async function isBlocked(a: string, b: string): Promise<boolean> {
  const rows = await db
    .select()
    .from(block)
    .where(or(
      and(eq(block.blockerId, a), eq(block.blockedId, b)),
      and(eq(block.blockerId, b), eq(block.blockedId, a)),
    ))
    .limit(1);
  return rows.length > 0;
}

export const newId = () => crypto.randomUUID();

export type ReactionSummary = { kind: string; by: string[] };

/**
 * Un mensaje privado como lo ve el chat. `expiresAt` solo viaja en los avisos de álbum activos:
 * hasta cuándo vale el acceso (ISO) o null si es sin límite. Ausente = vencido o de antes de guardar el álbum.
 */
export function serializeDm(
  m: typeof schema.directMessage.$inferSelect,
  reactions: ReactionSummary[] = [],
  expiresAt?: string | null,
  replyTo: { id: string; authorName: string | null; body: string | null } | null = null,
) {
  return {
    id: m.id,
    conversationId: m.conversationId,
    senderId: m.senderId,
    kind: m.kind === "text" && m.photoKey ? "photo" : m.kind,
    body: m.body,
    ...(m.albumId ? { albumId: m.albumId } : {}),
    // Las fotos temporales nunca viajan en la lista: se piden una sola vez con /open.
    // `?m=1`: antes de que el servidor escribiera la marca con quién mira (viewerMark.ts), estas fotos se guardaban
    // un año en el celu sin volver a pedirse; con otra dirección se piden de nuevo y llegan marcadas
    photo: m.expiring || !m.photoKey ? null : `${imageUrl(m.photoKey)}?m=1`,
    photoAi: m.photoKey ? aiOut(m.photoAi) : null,
    expiring: m.expiring,
    opened: Boolean(m.openedAt),
    readAt: m.readAt?.toISOString() ?? null,
    createdAt: m.createdAt.toISOString(),
    ...(expiresAt !== undefined ? { expiresAt } : null),
    replyTo,
    reactions,
  };
}

/** Reacciones de varios mensajes, agrupadas por tipo: [{ kind: "fuego", by: [userId, ...] }]. */
export async function reactionsFor(messageIds: string[]): Promise<Map<string, ReactionSummary[]>> {
  const out = new Map<string, ReactionSummary[]>();
  if (!messageIds.length) return out;
  const rows = await db.select().from(schema.reaction)
    .where(inArray(schema.reaction.messageId, messageIds))
    .orderBy(asc(schema.reaction.createdAt));
  for (const r of rows) {
    const list = out.get(r.messageId) ?? [];
    const k = list.find((x) => x.kind === r.kind);
    if (k) k.by.push(r.userId);
    else list.push({ kind: r.kind, by: [r.userId] });
    out.set(r.messageId, list);
  }
  return out;
}


/** Los clientes anteriores mandan mensajes sin clave de reintento. */
export function messageKey(value: string | undefined) {
  if (value === undefined) return null;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value))
    throw new HTTPException(400, { message: "Identificador de mensaje inválido" });
  return value;
}
