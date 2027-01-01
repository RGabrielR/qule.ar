import type { GroupMention, VisibleGroupMention } from "@mortero/shared/groupMentions";
import type { ZodiacSign } from "@mortero/shared/zodiac";
import type { HasPlace } from "./features/place/hasPlace";
import { createAuthClient } from "better-auth/react";
import { io, type Socket } from "socket.io-client";
import { SOCKET_RETRY_ERRORS } from "@mortero/shared/realtime";
import { forgetSavedMe } from "./features/startup/savedMe";

export const authClient = createAuthClient({ baseURL: window.location.origin, basePath: "/api/auth" });

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  const res = await fetch(`/api${path}`, {
    credentials: "include",
    ...rest,
    headers: json !== undefined ? { "content-type": "application/json", ...rest.headers } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  const data = await res.json().catch((error) => {
    // Un pedido de datos que llegó cortado es un error de carga: devolver {} rompía las pantallas que esperan una lista.
    // En los que guardan algo no se avisa, porque el servidor ya lo guardó.
    if (res.ok && res.status !== 204 && (rest.method ?? "GET") === "GET") throw error;
    return {};
  });
  if (!res.ok) throw new ApiError(res.status, data.error ?? "Algo salió mal");
  return data as T;
}

export const upload = <T,>(path: string, file: File, extra: Record<string, string> = {}, headers?: HeadersInit) => {
  const fd = new FormData();
  fd.append("file", file);
  for (const [k, v] of Object.entries(extra)) fd.append(k, v);
  return api<T>(path, { method: "POST", body: fd, headers });
};

let socket: Socket | null = null;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
/** Espera antes de reintentar: crece de a poco (2 s, 4 s, 8 s…) hasta un minuto como mucho. */
const retryDelay = (n: number) => Math.min(60_000, 2_000 * 2 ** n) * (0.75 + Math.random() / 2);

export function getSocket(): Socket {
  if (socket) return socket;
  // Solo WebSocket: el API corre en varios procesos y así cada conexión queda entera en uno (ver apps/api/src/cluster.ts)
  const s = io({ path: "/socket.io", withCredentials: true, transports: ["websocket"] });
  // Si el servidor rechaza la conexión por un cupo pasajero (muchos intentos o muchas pestañas abiertas),
  // Socket.IO no reintenta solo: sin esto, la pestaña quedaría sin chat en vivo hasta recargar.
  let retries = 0;
  s.on("connect", () => { retries = 0; });
  s.on("connect_error", (err) => {
    if (s.active || !SOCKET_RETRY_ERRORS.includes(err.message)) return;
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => { if (socket === s && !s.connected) s.connect(); }, retryDelay(retries++));
  });
  socket = s;
  return s;
}
export function closeSocket() {
  clearTimeout(retryTimer);
  forgetSavedMe();
  window.dispatchEvent(new Event("mortero:session-ended"));
  socket?.disconnect();
  socket = null;
}

// ---------- Tipos ----------

/**
 * Si una foto está hecha con IA según sus propios metadatos (ver packages/shared/src/aiProvenance.ts):
 * "generated" (creada por IA, lleva el chip), "edited" (foto real retocada con IA) o null (no trae señal).
 */
export type AiOrigin = "generated" | "edited" | null;

/**
 * explicit: su foto principal está marcada como explícita; se tapa según quien mira (ver features/explicit).
 * `photoAi` solo viene si la foto principal está hecha con IA.
 */
export type Author = { id: string; name: string; age: number | null; photo: string | null; explicit?: boolean; photoAi?: AiOrigin };

/** Una historia: una foto pública que dura 24 horas (ver routes/stories.ts en el API). */
export type Story = {
  id: string;
  url: string;
  thumb: string;
  ai: AiOrigin;
  explicit?: true;
  /** En las propias: todavía la está revisando el modelo de fotos explícitas y no la ve nadie más. */
  checking?: true;
  createdAt: string;
  expiresAt: string;
  /** En las propias: cuántas personas reaccionaron. */
  reactions?: number;
  /** En las de otras personas: con qué reaccioné yo. */
  myReaction?: string;
};

/** Alguien que reaccionó a una historia mía. */
export type StoryReactor = Author & { kind: string };

/** Las historias de una persona, agrupadas como llegan en el feed. `mine` solo está en el bloque propio. */
export type StoryPerson = Author & { mine?: true; stories: Story[] };

export type StoriesFeed = { people: StoryPerson[]; nextCursor: string | null };

/** Un toque recibido. */
export type Toque = Author & { kind: string; at: string; unseen: boolean };

/** Evento en vivo cuando cambian las reacciones de un mensaje. */
export type ReactionEvent = { scope: "dm" | "group"; messageId: string; conversationId?: string; groupId?: string; reactions: { kind: string; by: string[] }[] };

/** Una foto o video del perfil o del álbum. `thumb` es la miniatura (en los videos, un fotograma). */
export type Media = { url: string; kind: "photo" | "video"; thumb: string | null; seconds: number | null; ai: AiOrigin };

/** Alguien con acceso a uno de mis álbumes (una fila por persona y álbum). expiresAt null = sin límite. */
export type AlbumGrant = Author & { expiresAt: string | null; albumId: string; albumName: string };

/** Uno de mis álbumes privados. El primero es el álbum por defecto. */
export type MyAlbum = { id: string; name: string };

/** Un álbum privado de otra persona que me compartieron (o mío, en mi propio perfil). */
export type SharedAlbum = { id: string; name: string; count: number; videos: number; items: Media[]; expiresAt: string | null };

export type Profile = {
  displayName: string;
  birthdate: string;
  age: number;
  about: string | null;
  instagramUsername?: string | null;
  xUsername?: string | null;
  heightCm: number | null;
  weightKg: number | null;
  bodyType: string | null;
  position: string | null;
  tribes: string[];
  lookingFor: string[];
  kinks: string[];
  relationship: string | null;
  pronouns: string | null;
  zodiacSign: ZodiacSign | null;
  /** "si", "no" o null (sin decir). Ver features/place. */
  hasPlace: HasPlace | null;
  hivStatus: string | null;
  lastTested: string | null;
};

/** Tipos de aviso que se pueden apagar. Tienen que coincidir con NOTIFY_KINDS de la API (push.ts). */
export type NotifyKind = "mensajes" | "toques" | "respuestas" | "grupos" | "solicitudes" | "reportes" | "moderacion" | "moderacion_urgente";

export type StaffAccess = "owner" | "reports" | "sanctions" | "appeals" | "photoVerification" | "suggestions" | "metrics" | "dev";

/** Pedido de revisión de una suspensión, como lo ve la persona suspendida. */
export type Appeal = {
  status: "open" | "upheld" | "lifted";
  body: string;
  extra: string | null;
  response: string | null;
  createdAt: string;
  reviewedAt: string | null;
};

export type Me = {
  /** isAdmin: entra al panel de moderación. access: sus permisos del equipo ("owner" es la administración general). */
  /** emailVerified: si confirmó el mail. listed: si aparece en Gente (las cuentas nuevas, recién al confirmarlo). */
  user: { id: string; email: string; name: string; isAdmin: boolean; access: StaffAccess[]; emailVerified: boolean; listed: boolean };
  profile: (Profile & {
    hasLocation: boolean;
    showDistance: boolean;
    incognito: boolean;
    showAge: boolean;
    /** Tapar las fotos explícitas de los demás en la grilla y en los perfiles (ver features/explicit). */
    hideExplicit: boolean;
    /** Si recibe invitaciones a grupos. */
    groupInvites: boolean;
    /** Mostrar en mi perfil los grupos de los que soy dueño. */
    showGroups: boolean;
    /** Avisos que apagó (false). Lo que no está cuenta como prendido. */
    notifyPrefs: Partial<Record<NotifyKind, boolean>>;
    suspendedAt: string | null;
    suspendedUntil: string | null;
    suspendReason: string | null;
    /** Versión de los términos que aceptó (null: cuenta anterior a los términos) */
    termsVersion: string | null;
  }) | null;
  photos: (Media & { id: string; position: number; isPrivate: boolean; albumId: string | null } & ExplicitMark)[];
  albums: MyAlbum[];
};

/**
 * Lo que ve quien subió una foto del perfil sobre la marca de explícita: si está tapada para quien eligió no ver
 * fotos explícitas, y si pidió que la revisen ("requested") o moderación ya decidió ("reviewed").
 */
export type ExplicitMark = { explicit: boolean; explicitReview: "requested" | "reviewed" | null };

/** Un grupo en el perfil de su dueño. */
export type OwnedGroup = { id: string; name: string; photo: string | null; photoExplicit?: boolean; memberCount: number };

export type PublicProfile = Omit<Profile, "birthdate" | "age"> & {
  age: number | null;
  id: string;
  photos: string[];
  /** Cuáles de `photos` se ven borrosas, en el mismo orden. */
  photosBlur: boolean[];
  /** Los ids de `photos`, en el mismo orden (para avisar que una debería estar tapada). */
  photoIds: string[];
  /** Para cada foto de `photos`, si está hecha con IA. */
  photosAi: AiOrigin[];
  isMe: boolean;
  online: boolean;
  recent: boolean;
  distance: string | null;
  favorite: boolean;
  /** Tu nota privada sobre esta persona, si es favorita. */
  favoriteNote: string | null;
  // count y videos suman todos sus álbumes; albums son solo los que te compartió (items junta su contenido, null si ninguno)
  privateAlbum: { count: number; videos: number; items: Media[] | null; expiresAt: string | null; albums: SharedAlbum[] } | null;
  iSharedAlbum: boolean;
  sharedUntil: string | null;
  // Qué álbumes míos le compartí y hasta cuándo (expiresAt null = sin límite)
  myShares: { albumId: string; expiresAt: string | null }[];
  // El último toque que le mandé, si fue hace menos de 12 horas
  myToque: { kind: string; at: string } | null;
  /** Grupos en los que están las dos personas (sin General). */
  commonGroups?: { id: string; name: string; photo: string | null; photoExplicit?: boolean }[];
  /** Los grupos de los que es dueño, si eligió mostrarlos (vacío si no). */
  groups?: OwnedGroup[];
  paraYa?: ParaYa | null;
};

/** Un "para ya" activo: hasta cuándo, y lo que puso. */
export type ParaYa = { until: string; text: string | null; photos: Media[] };
/** El mío: si está activo y si todavía tengo el turno de hoy. */
export type MyParaYa = { active: ParaYa | null; available: boolean };

export type NearbyPerson = {
  id: string;
  name: string;
  age: number | null;
  photo: string | null;
  coverPhoto: string | null;
  /** La foto se ve borrosa: está marcada como explícita y elegiste taparlas. */
  blur: boolean;
  photoAi: AiOrigin;
  online: boolean;
  recent: boolean;
  distance: string | null;
  favorite: boolean;
  paraYa?: ParaYa;
};

/** Encuesta de un grupo: solo totales, nunca quién votó qué. myVote es mi opción (null si no voté). */
export type Poll = { options: string[]; counts: number[]; total: number; myVote?: number | null };
/** Totales nuevos de una encuesta, en vivo (sin el voto de nadie). */
export type PollEvent = { groupId: string; messageId: string; counts: number[]; total: number };

export type GroupMessage = {
  idempotencyKey?: string | null;
  id: string;
  groupId: string;
  body: string | null;
  mentions?: VisibleGroupMention[];
  editableMentions?: GroupMention[];
  status: "queued" | "published" | "cancelled" | "deleted";
  scheduledAt: string;
  photo?: "available" | "hidden" | null;
  audio?: { seconds: number | null; hidden: boolean };
  /** Si la foto está hecha con IA. */
  photoAi?: AiOrigin;
  /** true: marcada como explícita. "pending": recién llega y el modelo todavía no la revisó. Ver features/explicit. */
  photoExplicit?: boolean | "pending";
  // En los grupos solo se muestra nombre y foto, sin la edad
  author: Pick<Author, "id" | "name" | "photo" | "explicit">;
  /** beforeOpening: cita algo de antes de que el grupo se abriera, y entré después. */
  replyTo: { id: string; authorName: string; body: string | null; beforeOpening?: boolean } | null;
  reactions: { kind: string; by: string[] }[];
  /** Si es una encuesta: el texto (body) es la pregunta. Ver features/polls. */
  poll?: Poll | null;
  /** Si los links se pueden tocar: la cuenta que lo mandó tenía más de 24 h (ver canOpenLinks en el API). */
  canOpenLinks?: boolean;
};

export type Dm = {
  idempotencyKey?: string | null;
  id: string;
  conversationId: string;
  senderId: string;
  kind: "text" | "photo" | "album" | "album_revoked" | "album_expired";
  albumId?: string | null;
  // Solo en avisos de álbum activos: hasta cuándo vale el acceso (ISO) o null si es sin límite.
  expiresAt?: string | null;
  body: string | null;
  canOpenLinks?: boolean;
  photo: string | null;
  photoAi: AiOrigin;
  expiring: boolean;
  opened: boolean;
  readAt: string | null;
  createdAt: string;
  replyTo: { id: string; authorName: string | null; body: string | null } | null;
  /** Historia a la que responde. Sin miniatura si ya no está. */
  story?: { id: string; thumb: string | null; explicit?: true };
  reactions: { kind: string; by: string[] }[];
};

export type Role = "owner" | "moderator" | "member";

export type SpamRules = {
  intervalSeconds: number;
  burst: number;
  rotationWindow: number;
  rotationMax: number;
  newAccountHours: number;
  maxQueued: number;
};

export type MyGroup = {
  id: string;
  name: string;
  description: string | null;
  tags: string[];
  isGeneral: boolean;
  /** Foto del grupo (miniatura). null: sin foto. */
  photo: string | null;
  photoExplicit?: boolean;
  role: Role;
  memberCount: number;
  pendingCount: number;
  /** Silenciado: no suma en el contador de la barra de abajo. */
  muted: boolean;
  /** Último mensaje publicado. null: todavía no hay, o es el general (no se ordena). */
  lastMessageAt: string | null;
  /** Hay mensajes que no leí. El general nunca. */
  unread: boolean;
  /** Mensajes sin leer que me mencionan, del más viejo al más nuevo (también en el general). */
  mentions: string[];
  /** Grupo abierto: si salgo, puedo volver sin pedir ingreso. */
  openToAll?: boolean;
  /** Cuándo pasó de cerrado a abierto (fecha y hora ISO). Null si nació abierto o está cerrado. */
  openedAt?: string | null;
};

export type GroupListing = {
  id: string;
  name: string;
  description: string | null;
  tags: string[];
  photo: string | null;
  photoAi?: AiOrigin;
  /** Su foto está marcada como explícita (ver features/explicit). */
  photoExplicit?: boolean;
  memberCount: number;
  role: Role | null;
  pending: boolean;
  cooldownUntil: string | null;
  /** Se entra en el momento, sin que nadie acepte (ver openEntry.ts en el API). */
  openEntry?: boolean;
};

export type GroupInfo = GroupListing & {
  photoPilot?: boolean;
  /** Las fotos se habilitan solas cuando el grupo crece (ver @mortero/shared/groupPhotos). */
  photoAuto?: boolean;
  photoUploadsPaused?: boolean;
  audioPilot?: boolean;
  audioUploadsPaused?: boolean;
  /** Grupo abierto: lo elige el dueño. Null si en este grupo no se puede elegir, o si a mí me toca pedir ingreso. */
  openToAll?: boolean | null;
  /** Cuándo pasó de cerrado a abierto (fecha y hora ISO), para el aviso en el chat. Null si nació abierto o está cerrado. */
  openedAt?: string | null;
  /** Solo para quien administra, y solo los días de ingreso directo: si está abierto o lo cortaron. */
  directEntry?: "open" | "paused" | null;
  /** "Nadie brinda solo" entre noche y noche: cuándo vuelve (fecha y hora ISO) o null si terminó. */
  resting?: { back: string | null } | null;
  /** Para quien es parte de "Nadie brinda solo": cuándo se vacía y cuándo vuelve (ver RestNotice). */
  closing?: { at: string; back: string | null } | null;
  isGeneral: boolean;
  pendingMessage: string | null;
  muted: boolean;
  rules: SpamRules;
  pendingCount: number;
};

export type JoinRequest = { id: string; message: string | null; createdAt: string; newAccount: boolean; user: Author };
/** Una página de solicitudes: `total` (con los filtros puestos) viene solo en la primera. */
export type JoinRequestPage = { items: JoinRequest[]; nextCursor: string | null; total: number | null };
export type Member = Author & { role: Role; joinedAt: string };
export type MemberPage = { members: Member[]; nextOffset: number | null };

/** Dónde está una persona respecto de un grupo, para invitarla. */
export type InviteState = "member" | "invited" | "requested" | "declined" | null;
/** Alguien para invitar a un grupo, de la lista larga (como la grilla de Gente). */
export type InviteCandidate = Author & { online: boolean; distance: string | null; state: InviteState };
export type InviteCandidates = { people: InviteCandidate[]; total: number; hasMore: boolean; hasLocation: boolean };
export type InvitableGroup = { id: string; name: string; photo: string | null; photoExplicit?: boolean; state: InviteState };
/** Invitación pendiente de un grupo (la ven dueño y moderadores). */
export type SentInvite = { id: string; createdAt: string; user: Author };
/** Invitación que me mandaron. */
export type MyInvite = {
  id: string;
  createdAt: string;
  group: { id: string; name: string; description: string | null; photo: string | null; photoExplicit?: boolean; memberCount: number };
  invitedBy: Author | null;
};

export const ROLE_LABEL: Record<Role, string> = { owner: "Dueño", moderator: "Moderador", member: "Miembro" };

export type ChatContact = Author & { presence?: "online" | "recent" };
export type ConversationSummary = {
  id: string; lastMessageAt: string; other?: ChatContact; last: Dm; unread: number; muted: boolean;
  /** Si la otra persona está en tus favoritos (estrellita en la foto) */
  favorite?: boolean;
};

export type Viewer = Author & { viewedAt: string };
