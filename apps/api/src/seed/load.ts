import { readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hashPassword } from "better-auth/crypto";
import { not, like, sql } from "drizzle-orm";
import { aiOriginOf } from "../aiOrigin.js";
import { db, schema } from "../db/index.js";
import { env } from "../env.js";
import { snapToCell } from "../geo.js";
import { TERMS_VERSION } from "../legal.js";
import { saveImage, storageKind } from "../storage.js";
import { CHAT, EMAIL_DOMAIN, GROUPS, people, personId, PHOTO_GROUP, random, ROLES } from "./datos.js";

const photosDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "fotos");
const MINUTE = 60_000;
const DAY = 1440 * MINUTE;

export async function countPeople() {
  // Se cuenta antes de las migraciones: en una base nueva todavía no hay tabla
  const { rows } = await db.execute<{ ready: boolean }>(sql`select to_regclass('public."user"') is not null as ready`);
  if (!rows[0].ready) return { people: 0, others: 0 };
  const count = sql<number>`count(*)::int`;
  const [[all], [others]] = await Promise.all([
    db.select({ n: count }).from(schema.user),
    db.select({ n: count }).from(schema.user).where(not(like(schema.user.email, `%@${EMAIL_DOMAIN}`))),
  ]);
  return { people: all.n, others: others.n };
}

/**
 * Borra del disco lo que no es de esta carga: si alguien subió una foto suya al entorno de prueba, se va con el reinicio
 * y no queda suelta. Con STORAGE=s3 hay que vaciar el bucket de prueba a mano.
 */
async function deleteOldFiles(keep: Set<string>) {
  if (storageKind !== "disk") return;
  const uploads = path.join(env.DATA_DIR, "uploads");
  for (const entry of await readdir(uploads, { recursive: true, withFileTypes: true })) {
    if (entry.isFile() && !keep.has(entry.name)) await rm(path.join(entry.parentPath, entry.name), { force: true });
  }
}

/** Borra todo y carga los datos. Quien llama ya pasó por guard.ts. */
export async function loadTestData(password: string, now = new Date()) {
  const s = schema;
  const r = random(7);
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const list = people(now);

  // Fotos primero: si alguna falla, no se borró nada
  const files = (await readdir(photosDir)).filter((f) => f.endsWith(".webp")).sort();
  const read = (prefix: string) => Promise.all(files.filter((f) => f.startsWith(prefix)).map((f) => readFile(path.join(photosDir, f))));
  // Los dibujos declaran en sus metadatos que los hizo una IA: así se prueba la detección de verdad (aiOriginOf)
  const [portraits, sculptures, ai] = await Promise.all([read("retrato"), read("escultura"), read("ia")]);
  const photos: (typeof s.photo.$inferInsert)[] = [];
  const counts = new Map<string, number>();
  async function addPhoto(n: number, bytes: Buffer, extra: Partial<typeof s.photo.$inferInsert> = {}) {
    const userId = personId(n);
    const position = counts.get(userId) ?? 0;
    counts.set(userId, position + 1);
    photos.push({
      id: crypto.randomUUID(), userId, position, key: await saveImage(bytes), ai: await aiOriginOf(new Uint8Array(bytes)),
      createdAt: ago(r.int(1, 5000) * MINUTE), ...extra,
    });
  }
  // Seis de cada diez tienen foto, y algunas más de una. El resto muestra el lugar vacío, como en la app de verdad.
  // Las de los desnudos y las de IA tienen solo esa foto, así se ven en la grilla.
  const special = (n: number) => (n >= 20 && n < 20 + sculptures.length) || (n >= 30 && n < 30 + ai.length);
  let next = 0;
  for (const p of list) {
    if (special(p.n) || p.n === ROLES.empty || (p.n > ROLES.empty && r.chance(0.4))) continue;
    const howMany = p.n === ROLES.demo ? 4 : r.chance(0.25) ? 2 : 1;
    for (let i = 0; i < howMany; i++) await addPhoto(p.n, portraits[next++ % portraits.length]);
  }
  // Desnudos. El modelo (NudeNet) está entrenado con fotos de personas y a una escultura le da 0,2 como mucho, lejos del
  // 0,5 que hace falta: por eso las marca moderación, como cuando corrige al modelo. La última queda solo con el aviso de
  // alguien, para decidirla desde el panel. Para probar el modelo en sí hay que subir una foto.
  for (const [i, bytes] of sculptures.entries()) {
    const decided = i < sculptures.length - 1;
    await addPhoto(20 + i, bytes, decided
      ? { explicit: true, explicitReviewedAt: ago(DAY), explicitReviewedBy: personId(ROLES.admin) }
      : { explicitFlaggedAt: ago(DAY) });
  }
  const flagged = photos[photos.length - 1].id;
  for (const [i, bytes] of ai.entries()) await addPhoto(30 + i, bytes);
  const albums = [
    { id: "prueba-album-1", userId: personId(ROLES.demo), name: "Para compartir", position: 0 },
    { id: "prueba-album-2", userId: personId(11), name: "Privado", position: 0 },
  ];
  for (const [i, a] of albums.entries()) {
    for (const bytes of [sculptures[i], portraits[i + 5]]) await addPhoto(i ? 11 : ROLES.demo, bytes, { isPrivate: true, albumId: a.id });
  }
  const groupPhoto = await saveImage(portraits[10]);
  const chatPhotos = [await saveImage(portraits[12]), await saveImage(portraits[14])];

  const hash = await hashPassword(password);
  const admin = personId(ROLES.admin);
  const moderator = personId(ROLES.moderator);
  const demo = personId(ROLES.demo);
  const suspended = personId(ROLES.suspended);
  const suspendedAt = ago(2 * DAY);

  const members: (typeof s.groupMember.$inferInsert)[] = list.map((p) => ({ groupId: "general", userId: p.id, joinedAt: p.createdAt, lastReadAt: ago(3 * 60 * MINUTE) }));
  const messages: (typeof s.groupMessage.$inferInsert)[] = [];
  const chat = (groupId: string, size: number, count: number) => {
    let at = now.getTime() - 2 * MINUTE;
    for (let i = 0; i < count; i++) {
      // El mensaje de un globo sale de alguien que está en el grupo; la suspendida no habla
      let n = r.int(1, size);
      if (n === ROLES.suspended) n = ROLES.admin;
      const when = new Date(at);
      messages.push({ id: crypto.randomUUID(), groupId, userId: personId(n), body: r.pick(CHAT), status: "published", scheduledAt: when, createdAt: when });
      at -= r.int(1, 90) * MINUTE;
    }
    return new Date(now.getTime() - 2 * MINUTE);
  };
  chat("general", list.length, 150);
  const groups: (typeof s.group.$inferInsert)[] = GROUPS.map((g) => {
    const lastMessageAt = chat(g.id, g.members, g.messages);
    for (let n = 1; n <= g.members; n++) {
      members.push({
        groupId: g.id, userId: personId(n), role: n === ROLES.admin ? "owner" : n === ROLES.moderator && g.members > 10 ? "moderator" : "member",
        joinedAt: ago(9 * DAY), lastReadAt: n % 2 ? now : ago(5 * 60 * MINUTE),
      });
    }
    return {
      id: g.id, name: g.name, description: g.description, tags: [...g.tags], ownerId: admin, lastMessageAt,
      createdAt: ago(60 * DAY), photoKey: g.id === PHOTO_GROUP ? groupPhoto : null,
    };
  });
  for (const [i, photoKey] of chatPhotos.entries()) {
    const when = ago((10 + i * 45) * MINUTE);
    messages.push({ id: crypto.randomUUID(), groupId: PHOTO_GROUP, userId: personId(12 + i), body: "", photoKey, status: "published", scheduledAt: when, createdAt: when });
  }
  const pollId = crypto.randomUUID();
  messages.push({ id: pollId, groupId: PHOTO_GROUP, userId: admin, body: "¿Cuándo nos juntamos?", status: "published", scheduledAt: ago(30 * MINUTE), createdAt: ago(30 * MINUTE) });

  const conversations: (typeof s.conversation.$inferInsert)[] = [];
  const direct: (typeof s.directMessage.$inferInsert)[] = [];
  const talk = (a: string, b: string, count: number, minutesAgo: number) => {
    const [userA, userB] = [a, b].sort();
    const id = crypto.randomUUID();
    const last = ago(minutesAgo * MINUTE);
    conversations.push({ id, userA, userB, lastMessageAt: last, createdAt: ago(8 * DAY) });
    for (let i = 0; i < count; i++) {
      const at = new Date(last.getTime() - i * 7 * MINUTE);
      const senderId = i % 2 ? a : b;
      // El último, sin leer: para ver el contador en Mensajes
      direct.push({ id: crypto.randomUUID(), conversationId: id, senderId, body: r.pick(CHAT), createdAt: at, readAt: i === 0 ? null : at });
    }
  };
  for (let n = 8; n <= 40; n++) talk(demo, personId(n), r.int(1, 25), n * n);
  for (let n = 41; n <= 80; n += 2) talk(personId(n), personId(n + 1), r.int(1, 8), n * 60);

  await db.transaction(async (tx) => {
    // Las cuentas y los grupos arrastran casi todo lo demás; abajo, lo que queda suelto
    await tx.execute(sql`truncate table ${s.user}, ${s.group}, ${s.album}, ${s.report}, ${s.modAction}, ${s.mailLog}, ${s.verification}, ${s.wrappedTally}, ${s.suggestion}, ${s.reaction} cascade`);
    await tx.insert(s.user).values(list.map((p) => ({ id: p.id, name: p.displayName, email: p.email, emailVerified: true, createdAt: p.createdAt })));
    await tx.insert(s.account).values(list.map((p) => ({ id: `${p.id}-clave`, accountId: p.id, providerId: "credential", userId: p.id, password: hash })));
    await tx.insert(s.profile).values(list.map(({ n, id, email: _email, place, lat, lng, ...p }) => {
      const cell = place && snapToCell(lat, lng);
      return {
        ...p, userId: id, cellLat: cell?.lat ?? null, cellLng: cell?.lng ?? null, locationUpdatedAt: cell ? p.lastSeenAt : null,
        // Una de cada 25 no aceptó los términos nuevos: le tiene que aparecer el cartel
        termsVersion: n % 25 ? TERMS_VERSION : "2026-11-20", termsAcceptedAt: p.createdAt,
        ...(n === ROLES.suspended ? { suspendedAt, suspendReason: "Suspensión de prueba", suspendedBy: admin } : {}),
      };
    }));
    await tx.insert(s.album).values(albums);
    await tx.insert(s.photo).values(photos);
    await tx.insert(s.explicitFlag).values({ photoId: flagged, userId: personId(13) });
    await tx.insert(s.albumGrant).values([
      { albumId: albums[1].id, ownerId: albums[1].userId, granteeId: demo },
      { albumId: albums[0].id, ownerId: demo, granteeId: personId(12), expiresAt: new Date(now.getTime() + DAY) },
    ]);
    await tx.insert(s.group).values([
      { id: "general", name: "General", description: "El chat de toda la app, en modo lento para que nadie lo acapare.", isGeneral: true, createdAt: ago(300 * DAY) },
      ...groups,
    ]);
    await tx.insert(s.groupMember).values(members);
    await tx.insert(s.groupMessage).values(messages);
    await tx.insert(s.groupPoll).values({ messageId: pollId, options: ["Viernes", "Sábado", "Domingo"] });
    await tx.insert(s.groupPollVote).values(Array.from({ length: 20 }, (_, i) => ({ messageId: pollId, userId: personId(i + 10), option: i % 3 })));
    // Quieren entrar a los osos: una lista de solicitudes para aceptar o rechazar
    await tx.insert(s.groupJoinRequest).values(Array.from({ length: 12 }, (_, i) => ({
      id: crypto.randomUUID(), groupId: PHOTO_GROUP, userId: personId(60 + i), message: i % 3 ? "¡Hola! ¿Me suman?" : null, createdAt: ago(i * 100 * MINUTE),
    })));
    await tx.insert(s.groupInvite).values({ id: crypto.randomUUID(), groupId: "prueba-grupo-2", userId: demo, invitedBy: admin });
    await tx.insert(s.conversation).values(conversations);
    await tx.insert(s.directMessage).values(direct);
    await tx.insert(s.toque).values(Array.from({ length: 12 }, (_, i) => ({
      id: crypto.randomUUID(), fromId: personId(40 + i), toId: demo, kind: s.REACTIONS[i % s.REACTIONS.length], createdAt: ago(i * 200 * MINUTE),
    })));
    await tx.insert(s.favorite).values([8, 9, 10, 15].map((n) => ({ userId: demo, favoriteId: personId(n), note: n === 8 ? "Una nota privada de prueba" : null })));
    await tx.insert(s.profileView).values(Array.from({ length: 15 }, (_, i) => ({ viewerId: personId(50 + i), viewedId: demo, viewedAt: ago(i * 90 * MINUTE) })));
    await tx.insert(s.block).values({ blockerId: demo, blockedId: personId(90) });
    await tx.insert(s.staffPermission).values([
      ...(["reports", "sanctions", "appeals", "photoVerification", "suggestions"] as const).map((permission) => ({ userId: admin, permission })),
      { userId: moderator, permission: "reports", grantedBy: admin },
      { userId: moderator, permission: "appeals", grantedBy: admin },
    ]);
    const reported = list[ROLES.reported - 1];
    await tx.insert(s.report).values(["acoso", "perfil falso", "otro"].map((reason, i) => ({
      id: crypto.randomUUID(), reporterId: personId(70 + i), targetUserId: reported.id, targetName: reported.displayName, reason,
      details: "Reporte inventado para el entorno de prueba. Sirve para recorrer el panel de moderación de punta a punta: abrirlo, contestarlo y resolverlo.",
      createdAt: ago((i + 1) * 60 * MINUTE),
    })));
    await tx.insert(s.appeal).values({
      id: crypto.randomUUID(), userId: suspended, suspendedAt, suspendReason: "Suspensión de prueba", suspendedBy: admin,
      body: "Pedido de revisión inventado para el entorno de prueba.", createdAt: ago(DAY),
    });
    await tx.insert(s.suggestion).values({ id: crypto.randomUUID(), kind: "idea", body: "Una sugerencia de prueba para ver el buzón." });
  });
  await deleteOldFiles(new Set([...photos.map((p) => p.key), groupPhoto, ...chatPhotos]));
  return { people: list.length, groups: groups.length + 1, messages: messages.length + direct.length, photos: photos.length };
}
