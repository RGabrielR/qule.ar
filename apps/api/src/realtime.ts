import { isPromptQuote, promptQuote } from "@mortero/shared/nightPrompts";
import { activeSuspension, isSuspended } from "./suspensionStatus.js";
import { DM_EVENTS, SOCKET_ERRORS } from "@mortero/shared/realtime";
import type { Server as HttpServer } from "node:http";
import { and, eq, inArray, lte, sql } from "drizzle-orm";
import { createAdapter } from "@socket.io/cluster-adapter";
import { Server, type Socket } from "socket.io";
import { aiOut } from "./aiOrigin.js";
import { auth } from "./auth.js";
import { db, schema } from "./db/index.js";
import { authorsFor, blockedWith, canOpenLinks, reactionsFor } from "./lib.js";
import { notifyGroupMessage } from "./groupNotify.js";
import { markGroupPublished } from "./groupActivity.js";
import { historyCutsOf, membersWithoutAccess } from "./groupHistory.js";
import { pollsFor } from "./polls.js";
import { clustered, reserveSocket } from "./shared.js";
import { env } from "./env.js";
import { limit } from "./ratelimit.js";
import { needsEmailVerification } from "./verification.js";

const { groupMember, groupMessage } = schema;

let io: Server | null = null;

/** Quién tiene la app abierta ahora, en cualquier proceso del API (ver shared.ts). */
export { isOnline } from "./shared.js";

function touchLastSeen(userId: string) {
  db.update(schema.profile)
    .set({ lastSeenAt: new Date() })
    .where(eq(schema.profile.userId, userId))
    .catch(() => {});
}

export const userRoom = (id: string) => `user:${id}`;
export const groupRoom = (id: string) => `group:${id}`;

/**
 * El socket solo recibe: todo lo que se manda pasa por la API HTTP.
 * Con varios procesos, cada evento llega a los sockets de todos (adaptador de cluster) y la conexión es solo
 * por WebSocket: así cada conexión queda en un proceso, sin necesidad de "sesiones pegajosas".
 * `publishQueued`: este proceso publica los mensajes en cola (uno solo, el líder).
 */
export function attachRealtime(server: HttpServer, opts: { publishQueued: boolean }) {
  const origin = new URL(env.APP_URL).origin;
  io = new Server(server, {
    path: "/socket.io",
    maxHttpBufferSize: 8 * 1024,
    allowRequest: (req, done) => done(null, !req.headers.origin || req.headers.origin === origin),
    ...(clustered ? { adapter: createAdapter(), transports: ["websocket"] } : {}),
  });

  const admit = async (socket: Socket, next: (err?: Error) => void) => {
    const headers = new Headers();
    for (const [k, v] of Object.entries(socket.handshake.headers)) {
      if (typeof v === "string") headers.set(k, v);
    }
    const s = await auth.api.getSession({ headers });
    if (!s) return next(new Error(SOCKET_ERRORS.noSession));
    if (needsEmailVerification(s.user)) return next(new Error("Confirmá tu mail primero"));
    try {
      await limit(s.user.id, "socket");
    } catch {
      return next(new Error(SOCKET_ERRORS.tooManyAttempts));
    }
    const [p] = await db.select({ suspendedAt: schema.profile.suspendedAt, suspendedUntil: schema.profile.suspendedUntil }).from(schema.profile)
      .where(eq(schema.profile.userId, s.user.id));
    if (!p || isSuspended(p)) return next(new Error(SOCKET_ERRORS.noProfile));
    const release = await reserveSocket(s.user.id);
    if (!release) return next(new Error(SOCKET_ERRORS.tooManySockets));
    if (socket.conn.readyState !== "open") {
      release();
      return next(new Error(SOCKET_ERRORS.closed));
    }
    const onClose = () => {
      socket.conn.off("close", onClose);
      socket.off("disconnect", onClose);
      release();
    };
    socket.conn.once("close", onClose);
    socket.once("disconnect", onClose);
    socket.data.userId = s.user.id;
    next();
  };
  io.use((socket, next) => {
    // Si falla la base, la app reintenta sola (ver SOCKET_RETRY_ERRORS). Sin esto, el error cerraba el proceso.
    admit(socket, next).catch((e) => {
      // Solo la causa: el mensaje de Drizzle trae la consulta con sus datos
      console.error("No se pudo abrir una conexión en vivo:", e?.cause?.message ?? e?.name);
      next(new Error(SOCKET_ERRORS.closed));
    });
  });

  io.on("connection", async (socket) => {
    const userId: string = socket.data.userId;
    socket.join(userRoom(userId));
    touchLastSeen(userId);
    // "Escribiendo…": lo único que el socket acepta del cliente. Se verifica que sea parte de la charla.
    const convOther = new Map<string, string | null>();
    let lastTyping = 0;
    socket.on(DM_EVENTS.typing, async (p: unknown) => {
      const conversationId = typeof p === "object" && p && "conversationId" in p ? p.conversationId : "";
      if (typeof conversationId !== "string" || !conversationId || conversationId.length > 128 || Date.now() - lastTyping < 1000) return;
      lastTyping = Date.now();
      if (!convOther.has(conversationId)) {
        const rows = await db.select().from(schema.conversation).where(eq(schema.conversation.id, conversationId)).catch(() => null);
        if (!rows) return; // falló la base: este "escribiendo…" se pierde y el próximo vuelve a probar
        const [conv] = rows;
        const other = conv && (conv.userA === userId ? conv.userB : conv.userB === userId ? conv.userA : null);
        if (convOther.size >= 100) {
          const oldest = convOther.keys().next().value;
          if (oldest !== undefined) convOther.delete(oldest);
        }
        convOther.set(conversationId, other ?? null);
      }
      const other = convOther.get(conversationId);
      if (other) io?.to(userRoom(other)).emit(DM_EVENTS.typing, { conversationId });
    });
    socket.on("disconnect", () => {
      touchLastSeen(userId);
    });
    const groups = await db.select().from(groupMember).where(eq(groupMember.userId, userId)).catch(() => null);
    // Sin sus grupos, no le llegarían los mensajes. Se corta la conexión de abajo para que la app se reconecte sola.
    if (!groups) return socket.conn.close();
    for (const g of groups) socket.join(groupRoom(g.groupId));
  });

  if (opts.publishQueued) setInterval(() => publishDue().catch((e) => console.error("publishDue", e)), 1000);
}

/** Hace que todos los sockets de un usuario entren a (o salgan de) la sala de un grupo. */
export function syncGroupRoom(userId: string, groupId: string, join: boolean) {
  if (!io) return;
  if (join) io.in(userRoom(userId)).socketsJoin(groupRoom(groupId));
  else io.in(userRoom(userId)).socketsLeave(groupRoom(groupId));
}

/** Corta todas las conexiones en vivo de alguien (por ejemplo, al suspenderlo). */
export function disconnectUser(userId: string) {
  io?.in(userRoom(userId)).disconnectSockets(true);
}

export function emitToUser(userId: string, event: string, payload: unknown) {
  io?.to(userRoom(userId)).emit(event, payload);
}

/** Manda un evento a todo el grupo, sin mirar bloqueos (por ejemplo, para borrar mensajes que ya nadie debe ver). */
export function emitToGroupRoom(groupId: string, event: string, payload: unknown) {
  io?.to(groupRoom(groupId)).emit(event, payload);
}

/** Manda un evento a un grupo, salteando a quienes tienen un bloqueo con el autor. */
export async function emitToGroup(groupId: string, authorId: string, event: string, payload: unknown) {
  if (!io) return;
  const blocked = [...(await blockedWith(authorId))].map(userRoom);
  io.to(groupRoom(groupId)).except(blocked).emit(event, payload);
}

/** Cuánto se espera al modelo antes de mostrar una foto sin revisar. Lo normal son segundos; si no está corriendo, no la tapa para siempre. */
const EXPLICIT_WAIT_MS = 60_000;

/**
 * Si la foto va tapada para quien eligió no ver las explícitas (cada cliente lo aplica según su configuración):
 * true = el modelo la marcó, "pending" = recién llega y todavía no la vio.
 */
function photoExplicit(m: typeof groupMessage.$inferSelect): { photoExplicit?: true | "pending" } {
  if (!m.photoKey || m.photoHiddenAt) return {};
  if (m.photoExplicit) return { photoExplicit: true };
  return m.photoExplicit === null && Date.now() - m.createdAt.getTime() < EXPLICIT_WAIT_MS ? { photoExplicit: "pending" } : {};
}

/**
 * viewerId: para quién es (suma su voto en las encuestas y le tapa las citas a mensajes que no puede ver). Sin viewerId,
 * como en los eventos en vivo, no va ningún voto y las citas las tapa emitPublishedMessage.
 */
export async function serializeGroupMessages(rows: (typeof groupMessage.$inferSelect)[], viewerId?: string) {
  // Mensajes citados (respuestas)
  if (!rows.length) return [];
  const replyIds = [...new Set(rows.map((r) => r.replyToId).filter((x): x is string => Boolean(x)))];
  const senderIds = [...new Set(rows.map((r) => r.userId))];
  // Lo que no depende de nada va todo junto: abrir un grupo eran varias consultas en fila
  const [{ quoted, authors, cuts }, reactions, polls, created] = await Promise.all([
    (async () => {
      const [quoted, cuts] = replyIds.length
        ? await Promise.all([
            db.select().from(groupMessage).where(inArray(groupMessage.id, replyIds)),
            viewerId ? historyCutsOf(viewerId) : new Map<string, Date>(),
          ])
        : [[], new Map<string, Date>()];
      return { quoted, cuts, authors: await authorsFor([...senderIds, ...quoted.map((q) => q.userId)]) };
    })(),
    reactionsFor(rows.filter((r) => r.status === "published").map((r) => r.id)),
    pollsFor(rows.filter((r) => r.status === "published" || r.status === "queued").map((r) => r.id), viewerId),
    // Cuándo se creó cada cuenta, para saber si sus links se pueden tocar (ver canOpenLinks en lib.ts)
    db.select({ id: schema.user.id, createdAt: schema.user.createdAt }).from(schema.user)
      .where(inArray(schema.user.id, senderIds))
      .then((us) => new Map(us.map((u) => [u.id, u.createdAt]))),
  ]);
  const quotedById = new Map(quoted.map((q) => [q.id, q]));
  // En los grupos se muestra solo el nombre y la foto, sin la edad
  const author = (id: string) => {
    const a = authors.get(id);
    return a ? { id: a.id, name: a.name, photo: a.photo, ...(a.explicit && { explicit: a.explicit }) } : { id, name: "Cuenta borrada", photo: null };
  };
  return rows.map((r) => {
    const q = r.replyToId ? quotedById.get(r.replyToId) : undefined;
    const cut = cuts.get(r.groupId);
    const quote = q && { id: q.id, authorName: author(q.userId).name, body: q.status === "published" ? (q.audioKey ? "Nota de voz" : q.photoKey ? "Foto" : q.body.slice(0, 160)) : null };
    return {
      id: r.id,
      idempotencyKey: r.userId === viewerId ? r.idempotencyKey : undefined,
      groupId: r.groupId,
      body: r.status === "deleted" ? null : r.body,
      mentions: r.mentions.length ? r.mentions.map((mention) => ({
        start: mention.start, end: mention.end, ...("everyone" in mention && { everyone: mention.everyone }),
      })) : undefined,
      editableMentions: r.status === "queued" && r.userId === viewerId && r.mentions.length ? r.mentions : undefined,
      status: r.status,
      photo: r.photoKey ? (r.photoHiddenAt ? "hidden" : "available") : null,
      photoAi: r.photoKey ? aiOut(r.photoAi) : null,
      ...photoExplicit(r),
      ...(r.audioKey && { audio: { seconds: r.audioSeconds, hidden: Boolean(r.audioHiddenAt) } }),
      scheduledAt: r.scheduledAt.toISOString(),
      author: author(r.userId),
      reactions: reactions.get(r.id) ?? [],
      poll: polls.get(r.id) ?? null,
      canOpenLinks: created.has(r.userId) && canOpenLinks(r.scheduledAt, created.get(r.userId)!),
      replyTo: quote
        ? (cut && q!.scheduledAt < cut ? withoutText(quote) : quote)
        : r.replyToId ? promptQuote(r.replyToId) : null,
    };
  });
}

/** Una cita a un mensaje de antes de que el grupo se abriera, para quien entró después (ver groupHistory.ts). */
function withoutText(quote: { id: string; authorName: string }) {
  return { id: quote.id, authorName: quote.authorName, body: null, beforeOpening: true };
}

/** La clave de reintento solo vuelve a los dispositivos del remitente. */
export async function emitPublishedMessage(message: Awaited<ReturnType<typeof serializeGroupMessages>>[number], key: string | null) {
  if (!io) return;
  const authorId = message.author.id;
  const quote = message.replyTo;
  const [blocked, cut] = await Promise.all([
    blockedWith(authorId),
    quote && !isPromptQuote(quote.id) ? membersWithoutAccess(quote.id) : ([] as string[]),
  ]);
  const excluded = [...blocked, authorId].map(userRoom);
  const forGroup = { ...message, idempotencyKey: undefined };
  io.to(groupRoom(message.groupId)).except([...excluded, ...cut.map(userRoom)]).emit("group:message", forGroup);
  if (quote && cut.length) {
    // Les llega el mensaje, pero sin el texto de lo que cita
    io.to(cut.map(userRoom)).except(excluded).emit("group:message", { ...forGroup, replyTo: withoutText(quote) });
  }
  // Quien contestó, salió y volvió a entrar mientras su respuesta esperaba en la cola tampoco ve lo que citó
  const own = quote && cut.includes(authorId) ? { ...message, replyTo: withoutText(quote) } : message;
  emitToUser(authorId, "group:message", { ...own, idempotencyKey: key });
}

/** Publica los mensajes en cola a los que ya les tocó salir. */
async function publishDue() {
  const due = await db
    .update(groupMessage)
    .set({ status: "published" })
    .where(and(
      eq(groupMessage.status, "queued"), lte(groupMessage.scheduledAt, new Date()),
      sql`not exists (
        select 1 from ${schema.profile}
        where ${schema.profile.userId} = ${groupMessage.userId} and ${activeSuspension()}
      )`,
    ))
    .returning();
  if (!due.length) return;
  const out = await serializeGroupMessages(due);
  for (const [index, message] of out.entries()) {
    await emitPublishedMessage(message, due[index].idempotencyKey);
  }
  for (const row of due) {
    await markGroupPublished(row).catch((e) => console.error("markGroupPublished", e));
    notifyGroupMessage(row).catch((e) => console.error("notifyGroupMessage", e));
  }
}
