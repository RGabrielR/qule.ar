import {
  pgTable, varchar, text, timestamp, boolean, integer, date, jsonb, uniqueIndex, index, primaryKey, doublePrecision, real,
} from "drizzle-orm/pg-core";
import type { MetricsData } from "@mortero/shared/metrics";
import type { TimedScreen } from "@mortero/shared/timings";
import type { GroupMention } from "@mortero/shared/groupMentions";
import { ZODIAC_SIGNS } from "@mortero/shared/zodiac";
import { sql } from "drizzle-orm";
import { encryptedMessageText, encryptedText } from "../crypt.js";

// ---------- Better Auth (no cambiar nombres de campos) ----------

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
}, (t) => [index("session_user_idx").on(t.userId)]);

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("account_user_idx").on(t.userId)]);

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------- Perfil ----------

/** Valores posibles de profile.hasPlace. Sin dato (null) es "sin decir". */
export const HAS_PLACE = ["si", "no"] as const;

export const profile = pgTable("profile", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  displayName: text("display_name").notNull(),
  birthdate: date("birthdate").notNull(),
  showAge: boolean("show_age").notNull().default(true),
  about: text("about"),
  instagramUsername: varchar("instagram_username", { length: 30 }),
  xUsername: varchar("x_username", { length: 15 }),
  heightCm: integer("height_cm"),
  weightKg: integer("weight_kg"),
  bodyType: text("body_type"),
  position: text("position"),
  tribes: jsonb("tribes").$type<string[]>().notNull().default([]),
  lookingFor: jsonb("looking_for").$type<string[]>().notNull().default([]),
  // Morbos (KINKS). Opcional, lo elige cada persona; nunca se deduce de otra cosa.
  kinks: jsonb("kinks").$type<string[]>().notNull().default([]),
  relationship: text("relationship"),
  pronouns: text("pronouns"),
  zodiacSign: text("zodiac_sign", { enum: ZODIAC_SIGNS }),
  // Si tiene lugar para recibir: "si", "no" o null (sin decir). Opcional, lo elige cada persona; nunca se deduce de otra cosa.
  hasPlace: text("has_place"),
  // Datos de salud (sensibles, Ley 25.326 art. 2 y 7): se guardan cifrados con DATA_KEY. Ver src/crypt.ts
  hivStatus: encryptedText("hiv_status"),
  lastTested: encryptedText("last_tested"),
  // Ubicación: SOLO se guarda el centro de una celda de ~500 m, nunca la posición exacta
  cellLat: doublePrecision("cell_lat"),
  cellLng: doublePrecision("cell_lng"),
  locationUpdatedAt: timestamp("location_updated_at", { withTimezone: true }),
  showDistance: boolean("show_distance").notNull().default(true),
  // Incógnito: no aparecés en la grilla, no se ve si estás en línea y tus visitas no quedan registradas
  incognito: boolean("incognito").notNull().default(false),
  // Tapar las fotos explícitas de otras personas en la grilla y en los perfiles (ver src/explicit/). Prendido para
  // las cuentas nuevas; la migración 0031 lo deja apagado para las que ya existían.
  hideExplicit: boolean("hide_explicit").notNull().default(true),
  // Recibir invitaciones a grupos. Si lo apaga, no aparece en la lista para invitar (ver inviteCandidates.ts)
  groupInvites: boolean("group_invites").notNull().default(true),
  // Mostrar en el perfil los grupos de los que es dueño (ver ownedGroups.ts). Apagado: quien no es parte de un grupo no
  // ve quién lo administra, así que mostrarlo lo decide cada persona.
  showGroups: boolean("show_groups").notNull().default(false),
  // Qué avisos quiere recibir. Lo que no está guardado cuenta como "sí" (ver NOTIFY_KINDS en push.ts).
  notifyPrefs: jsonb("notify_prefs").$type<Partial<Record<string, boolean>>>().notNull().default({}),
  // Moderación: una cuenta suspendida no puede usar la app y no aparece en ningún lado
  suspendedAt: timestamp("suspended_at", { withTimezone: true }),
  suspendedUntil: timestamp("suspended_until", { withTimezone: true }),
  suspendReason: text("suspend_reason"),
  // Quién suspendió (para que la apelación la revise, si se puede, otra persona). null en las suspensiones viejas.
  suspendedBy: text("suspended_by"),
  // Términos y privacidad: qué versión aceptó y cuándo (prueba del consentimiento, Ley 25.326)
  termsVersion: text("terms_version"),
  termsAcceptedAt: timestamp("terms_accepted_at", { withTimezone: true }),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("profile_cell_idx").on(t.cellLat, t.cellLng),
  // La grilla de Cerca: solo quienes se muestran, de la última vez vista hacia atrás (ver routes/nearby.ts)
  index("profile_grid_idx").on(t.lastSeenAt.desc()).where(sql`${t.incognito} = false and ${t.suspendedAt} is null`),
  index("profile_suspension_expiry_idx").on(t.suspendedUntil).where(sql`${t.suspendedUntil} is not null`),
]);

/**
 * Álbumes privados de cada persona (por ejemplo, uno para cuando es activo y otro para cuando es pasivo).
 * Cada uno se comparte por separado. El primero (position 0) es el álbum por defecto: ahí van las fotos y
 * videos que se suben sin elegir álbum y, con la migración 0019, todo lo que ya estaba en el álbum único.
 */
export const album = pgTable("album", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  position: integer("position").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("album_user_idx").on(t.userId, t.position)]);

export const photo = pgTable("photo", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  key: text("key").notNull(),
  position: integer("position").notNull().default(0),
  isPrivate: boolean("is_private").notNull().default(false),
  // En qué álbum privado está. Solo tiene valor si isPrivate; al borrar el álbum se borran sus archivos (ver premium.ts).
  albumId: text("album_id").references(() => album.id),
  // "photo" o "video". Los videos solo pueden estar en el álbum privado.
  kind: text("kind").notNull().default("photo"),
  // Miniatura del video (una foto .webp sacada del primer segundo)
  posterKey: text("poster_key"),
  seconds: integer("seconds"),
  // Fotos explícitas (ver src/explicit/): un modelo que corre en nuestro servidor revisa las fotos del perfil.
  // La marca sirve SOLO para tapar la foto a quien eligió no verlas: no ordena la grilla, no filtra y no
  // cuenta en moderación. Subir fotos así sigue estando permitido.
  // Cuándo la revisó el modelo (null: todavía no, o es privada) y qué tan seguro estaba (0 a 1).
  explicitCheckedAt: timestamp("explicit_checked_at", { withTimezone: true }),
  explicitScore: real("explicit_score"),
  explicit: boolean("explicit").notNull().default(false),
  // Quien subió la foto pidió que la revisen (si el modelo se equivocó)
  explicitReviewRequestedAt: timestamp("explicit_review_requested_at", { withTimezone: true }),
  // Moderación la revisó: su decisión queda en `explicit` y el modelo no la vuelve a tocar
  explicitReviewedAt: timestamp("explicit_reviewed_at", { withTimezone: true }),
  explicitReviewedBy: text("explicit_reviewed_by").references(() => user.id, { onDelete: "set null" }),
  // Alguien que tiene las fotos explícitas tapadas avisó que esta debería estarlo (ver explicitFlag). Se limpia
  // cuando moderación decide.
  explicitFlaggedAt: timestamp("explicit_flagged_at", { withTimezone: true }),
  // Lo que vio el modelo, por clase de NudeNet: el puntaje más alto de las cajas donde esa clase fue la más
  // probable. Sirve para calibrar (ver explicit/calibration.ts), no para decidir.
  explicitLabels: jsonb("explicit_labels").$type<Record<string, number>>(),
  // Hecha con IA según sus propios metadatos: "generated" (creada por IA) o "edited" (real, retocada con IA).
  // null = no trae señal, lo que no prueba que sea real. Ver src/aiOrigin.ts.
  ai: text("ai"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("photo_user_idx").on(t.userId, t.position),
  // /files/:key busca la foto por archivo en cada imagen que se muestra
  index("photo_key_idx").on(t.key),
  index("photo_poster_key_idx").on(t.posterKey),
  // La cola del modelo: fotos del perfil que todavía no revisó, de la más nueva a la más vieja
  index("photo_explicit_queue_idx").on(t.createdAt.desc())
    .where(sql`${t.explicitCheckedAt} is null and ${t.explicitReviewedAt} is null and ${t.isPrivate} = false and ${t.kind} = 'photo'`),
  // Pedidos de revisión para moderación
  index("photo_explicit_review_idx").on(t.explicitReviewRequestedAt).where(sql`${t.explicitReviewRequestedAt} is not null`),
  // Avisos de "debería estar tapada" para moderación
  index("photo_explicit_flag_idx").on(t.explicitFlaggedAt).where(sql`${t.explicitFlaggedAt} is not null`),
  // Decisiones de moderación, para calibrar el modelo
  index("photo_explicit_reviewed_idx").on(t.explicitReviewedAt).where(sql`${t.explicitReviewedAt} is not null`),
]);

/**
 * "Esta foto debería estar tapada": quién avisó. Uno por persona y foto (avisar dos veces no suma). Solo es un
 * pedido de revisión para moderación y un dato para calibrar el modelo; no es un reporte y no suma en el historial
 * de nadie.
 */
export const explicitFlag = pgTable("explicit_flag", {
  photoId: text("photo_id").notNull().references(() => photo.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.photoId, t.userId] })]);

/**
 * Historias: fotos que se muestran a toda la comunidad durante 24 horas y después se borran (ver routes/stories.ts).
 * Cada historia es una fila y un archivo propio. `hiddenAt` la oculta sin borrarla, para moderación.
 */
export const story = pgTable("story", {
  id: text("id").primaryKey(),
  authorId: text("author_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  key: text("key").notNull(),
  // Reintento de la misma publicación desde la web: no se duplica (ver messageKey en lib.ts)
  idempotencyKey: text("idempotency_key"),
  // Hecha con IA según sus metadatos: "generated" o "edited"; null si no trae señal (ver src/aiOrigin.ts)
  ai: text("ai"),
  // Misma revisión de fotos explícitas que las del perfil (ver src/explicit/)
  explicitCheckedAt: timestamp("explicit_checked_at", { withTimezone: true }),
  explicitScore: real("explicit_score"),
  explicit: boolean("explicit").notNull().default(false),
  explicitReviewRequestedAt: timestamp("explicit_review_requested_at", { withTimezone: true }),
  explicitReviewedAt: timestamp("explicit_reviewed_at", { withTimezone: true }),
  explicitReviewedBy: text("explicit_reviewed_by").references(() => user.id, { onDelete: "set null" }),
  // Se calcula al publicar (24 h) y se filtra en cada lectura. El barrido de vencidas borra el archivo y la fila.
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  /** Moderación la oculta sin borrarla; deja de aparecer y de servirse. */
  hiddenAt: timestamp("hidden_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  // El mismo reintento de la misma persona no crea otra historia (varias filas con NULL están permitidas)
  uniqueIndex("story_author_idempotency_idx").on(t.authorId, t.idempotencyKey),
  index("story_author_idx").on(t.authorId, t.createdAt),
  index("story_created_idx").on(t.createdAt, t.id),
  index("story_expiry_idx").on(t.expiresAt),
  index("story_key_idx").on(t.key),
]);

/**
 * Reacción a una historia, una por persona. La ve solo quien la publicó. Se va sola cuando la historia vence o se
 * borra, y cuando se borra cualquiera de las dos cuentas.
 */
export const storyReaction = pgTable("story_reaction", {
  storyId: text("story_id").notNull().references(() => story.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // una de MESSAGE_REACTIONS o NEW_YEAR_REACTIONS
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.storyId, t.userId] }), index("story_reaction_user_idx").on(t.userId)]);

/**
 * Archivos que no se pudieron borrar en el momento (por ejemplo, porque el almacenamiento no respondió).
 * El barrido de borrados los reintenta con espera creciente hasta que salen (ver src/deletions.ts).
 */
export const fileDeletion = pgTable("file_deletion", {
  key: text("key").primaryKey(),
  // Para el registro: no dice quién, solo de qué tipo de contenido era
  reason: text("reason"),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("file_deletion_due_idx").on(t.nextAttemptAt)]);

/** A quién le compartiste cada álbum privado. Se puede revocar en cualquier momento. */
export const albumGrant = pgTable("album_grant", {
  albumId: text("album_id").notNull().references(() => album.id, { onDelete: "cascade" }),
  // Dueño del álbum, repetido para revocar todo de una (bloqueos, "quitar todos los accesos")
  ownerId: text("owner_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  granteeId: text("grantee_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  // Hasta cuándo lo puede ver. null = sin límite.
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.albumId, t.granteeId] }),
  index("album_grant_grantee_idx").on(t.granteeId),
  index("album_grant_owner_idx").on(t.ownerId, t.granteeId),
]);

/** Quién vio tu perfil (una fila por persona, con la última visita). */
export const profileView = pgTable("profile_view", {
  viewerId: text("viewer_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  viewedId: text("viewed_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  viewedAt: timestamp("viewed_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.viewerId, t.viewedId] }), index("pv_viewed_idx").on(t.viewedId, t.viewedAt)]);

export const favorite = pgTable("favorite", {
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  favoriteId: text("favorite_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  // Nota privada sobre esa persona: solo la ve quien la escribió. Se va con el favorito.
  // Cifrada (ver src/crypt.ts), como el estado serológico: habla de otra persona y puede decir cosas muy sensibles.
  note: encryptedText("note"),
}, (t) => [primaryKey({ columns: [t.userId, t.favoriteId] }), index("favorite_favorite_idx").on(t.favoriteId)]);

// ---------- Seguridad ----------

export const block = pgTable("block", {
  blockerId: text("blocker_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  blockedId: text("blocked_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.blockerId, t.blockedId] }), index("block_blocked_idx").on(t.blockedId)]);

export const report = pgTable("report", {
  id: text("id").primaryKey(),
  // Si se borra la cuenta de quien reportó o de quien fue reportado, el reporte queda (con la copia de abajo):
  // es la prueba que moderación tiene que poder preservar (ver docs/MODERACION.md).
  reporterId: text("reporter_id").references(() => user.id, { onDelete: "set null" }),
  targetUserId: text("target_user_id").references(() => user.id, { onDelete: "set null" }),
  messageId: text("message_id"),
  messageKind: text("message_kind"), // "group" | "dm" | "story"
  // Reporte de un grupo (por su nombre, su descripción o lo que pasa adentro). Si el grupo se purga, queda la copia.
  groupId: text("group_id").references(() => group.id, { onDelete: "set null" }),
  // Copia al momento del reporte: el nombre visible, el texto del mensaje y los archivos (la foto del mensaje
  // o, si se reporta un perfil por algo urgente, sus fotos públicas). Esos archivos no se borran mientras
  // el reporte esté abierto o haya terminado en una medida; si se descarta, se liberan.
  targetName: text("target_name"),
  // Cifrada (ver src/crypt.ts): no se puede comparar en la base, se compara después de leerla
  messageBody: encryptedMessageText("message_body"),
  evidenceKeys: jsonb("evidence_keys").$type<string[]>().notNull().default([]),
  captureKey: text("capture_key"),
  photoMatch: jsonb("photo_match").$type<{ photoId: string; viewerId: string; variant: "photo" | "thumb"; at: string }>(),
  moderatorResponse: encryptedMessageText("moderator_response"),
  respondedAt: timestamp("responded_at", { withTimezone: true }),
  reason: text("reason").notNull(),
  details: text("details"),
  status: text("status").notNull().default("open"), // open | dismissed | actioned
  resolvedBy: text("resolved_by").references(() => user.id, { onDelete: "set null" }),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  resolution: text("resolution"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("report_status_idx").on(t.status, t.createdAt),
  index("report_target_history_idx").on(t.targetUserId, t.createdAt, t.id),
  index("report_group_history_idx").on(t.groupId, t.createdAt, t.id),
  index("report_reporter_history_idx").on(t.reporterId, t.createdAt, t.id),
]);

/** Suscripciones de notificaciones push (una por navegador o dispositivo). */
export const pushSubscription = pgTable("push_subscription", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  // Dominio desde el que se activó (las suscripciones son por dominio). null = de antes de guardarlo.
  origin: text("origin"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("push_user_idx").on(t.userId)]);

// ---------- Grupos ----------

export type SpamRules = {
  intervalSeconds: number; // segundos por mensaje
  burst: number;           // mensajes seguidos permitidos
  rotationWindow: number;  // últimos N mensajes que se miran
  rotationMax: number;     // si tenés esta cantidad o más entre los últimos N, se duplica el cooldown
  newAccountHours: number; // horas en que una cuenta se considera nueva
  maxQueued: number;       // mensajes en cola por persona
};

export const DEFAULT_SPAM_RULES: SpamRules = {
  intervalSeconds: 60,
  burst: 2,
  rotationWindow: 20,
  rotationMax: 3,
  newAccountHours: 24,
  maxQueued: 3,
};

export const group = pgTable("group", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  tags: jsonb("tags").$type<string[]>().notNull().default([]),
  ownerId: text("owner_id").references(() => user.id, { onDelete: "set null" }),
  isGeneral: boolean("is_general").notNull().default(false),
  // Foto del grupo (la pone el dueño). El general no tiene: muestra el logo de la app.
  photoKey: text("photo_key"),
  // Desde cuándo se pueden mandar fotos, por tamaño y antigüedad (ver groupPhotoRollout.ts). No se pierde si el
  // grupo se achica: si no, sus fotos dejarían de verse.
  photosEnabledAt: timestamp("photos_enabled_at", { withTimezone: true }),
  photoUploadsPaused: boolean("photo_uploads_paused").notNull().default(false),
  audioUploadsPaused: boolean("audio_uploads_paused").notNull().default(false),
  // Quien administra "Nadie brinda solo" cortó el ingreso directo: se vuelve a entrar con solicitud (ver openEntry.ts)
  directEntryPaused: boolean("direct_entry_paused").notNull().default(false),
  // Grupo abierto: lo elige el dueño al crearlo o editarlo y se entra sin que nadie acepte (ver openEntry.ts)
  openToAll: boolean("open_to_all").notNull().default(false),
  // La última vez que pasó de cerrado a abierto: quien entra directo ve los mensajes desde ahí (ver groupHistory.ts).
  // null = nunca se abrió, o nació abierto.
  openedAt: timestamp("opened_at", { withTimezone: true }),
  // Si la foto del grupo está hecha con IA (como photo.ai)
  photoAi: text("photo_ai"),
  // Si el modelo la marcó como explícita (ver src/explicit/): solo la tapa a quien eligió no verlas. null: sin revisar
  photoExplicit: boolean("photo_explicit"),
  spamRules: jsonb("spam_rules").$type<SpamRules>().notNull().default(DEFAULT_SPAM_RULES),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  // Cuándo se publicó el último mensaje: ordena "Mis grupos" como los chats y dice si hay algo sin leer, sin
  // recorrer group_message. Se actualiza al publicar. El general no la usa (siempre tiene mensajes) y queda null.
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
  // Dado de baja (por moderación, o por su dueño si tenía reportes): desaparece para todo el mundo pero queda
  // guardado 90 días como prueba (ver moderation.ts y docs/MODERACION.md). null = activo.
  removedAt: timestamp("removed_at", { withTimezone: true }),
  removedReason: text("removed_reason"),
}, (t) => [
  index("group_tags_idx").using("gin", t.tags),
  // La cola del modelo: fotos de grupos sin revisar
  index("group_photo_explicit_queue_idx").on(t.createdAt).where(sql`${t.photoKey} is not null and ${t.photoExplicit} is null`),
]);

export const groupMember = pgTable("group_member", {
  groupId: text("group_id").notNull().references(() => group.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  role: text("role").notNull().default("member"), // owner | moderator | member
  // Silenciado: no llegan avisos de mensajes nuevos (las respuestas a tus mensajes sí)
  muted: boolean("muted").notNull().default(false),
  joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  // Desde cuándo ve los mensajes. null = ve todo (ver groupHistory.ts)
  historyFrom: timestamp("history_from", { withTimezone: true }),
  // Hasta cuándo leyó el grupo: si group.last_message_at es posterior, el grupo tiene mensajes sin leer
  lastReadAt: timestamp("last_read_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.groupId, t.userId] }), index("group_member_user_idx").on(t.userId)]);

/**
 * A quién mencionaron en cada mensaje de grupo publicado, para mostrar la @ en Mis grupos y saltar a la mención.
 * Se anota al publicarse el mensaje (groupMentionsRecord.ts). Es chica: solo los mensajes con menciones.
 */
export const groupMentionRecipient = pgTable("group_mention_recipient", {
  messageId: text("message_id").notNull().references(() => groupMessage.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  groupId: text("group_id").notNull().references(() => group.id, { onDelete: "cascade" }),
  at: timestamp("at", { withTimezone: true }).notNull(),
}, (t) => [primaryKey({ columns: [t.messageId, t.userId] }), index("gmr_user_at_idx").on(t.userId, t.at)]);

/**
 * Solicitudes de ingreso. Nadie puede meter a otra persona en un grupo: se entra pidiendo o aceptando una invitación (group_invite).
 * status: pending | accepted | rejected | cancelled | removed (expulsión, sirve para el período de espera)
 */
export const groupJoinRequest = pgTable("group_join_request", {
  id: text("id").primaryKey(),
  groupId: text("group_id").notNull().references(() => group.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  message: text("message"),
  status: text("status").notNull().default("pending"),
  resolvedBy: text("resolved_by").references(() => user.id, { onDelete: "set null" }),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  // Lista paginada de solicitudes: pendientes de un grupo, de la más nueva a la más vieja
  index("gjr_group_status_created_idx").on(t.groupId, t.status, t.createdAt, t.id),
  index("gjr_user_idx").on(t.userId, t.groupId),
  index("gjr_resolved_by_idx").on(t.resolvedBy),
]);

/**
 * Invitaciones: dueño o moderadores invitan a alguien y esa persona elige si entra.
 * Nadie queda adentro de un grupo sin haberlo aceptado.
 * status: pending | accepted | declined | cancelled
 */
export const groupInvite = pgTable("group_invite", {
  id: text("id").primaryKey(),
  groupId: text("group_id").notNull().references(() => group.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  invitedBy: text("invited_by").references(() => user.id, { onDelete: "set null" }),
  status: text("status").notNull().default("pending"),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("gi_group_status_idx").on(t.groupId, t.status),
  index("gi_user_status_idx").on(t.userId, t.status),
]);

export const groupMessage = pgTable("group_message", {
  id: text("id").primaryKey(),
  idempotencyKey: text("idempotency_key"),
  groupId: text("group_id").notNull().references(() => group.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  mentions: jsonb("mentions").$type<GroupMention[]>().notNull().default([]),
  photoKey: text("photo_key"),
  // Si la foto está hecha con IA (como photo.ai)
  photoAi: text("photo_ai"),
  // Si el modelo la marcó como explícita (como group.photoExplicit). null: sin revisar
  photoExplicit: boolean("photo_explicit"),
  photoHiddenAt: timestamp("photo_hidden_at", { withTimezone: true }),
  audioKey: text("audio_key"),
  audioSeconds: integer("audio_seconds"),
  audioHiddenAt: timestamp("audio_hidden_at", { withTimezone: true }),
  // Mensaje citado al responder (del mismo grupo), o la consigna: "consigna:<id>" (ver nightPrompts en packages/shared)
  replyToId: text("reply_to_id"),
  status: text("status").notNull(), // queued | published | cancelled | deleted
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("gm_sender_idempotency_idx").on(t.userId, t.idempotencyKey),
  index("gm_group_sched_idx").on(t.groupId, t.status, t.scheduledAt),
  index("gm_user_idx").on(t.groupId, t.userId, t.scheduledAt),
  // Al borrar una cuenta se borran sus mensajes: sin esto había que recorrer la tabla entera
  index("gm_author_idx").on(t.userId),
  index("gm_photo_idx").on(t.photoKey).where(sql`${t.photoKey} is not null`),
  // Las fotos de un grupo, de la más nueva a la más vieja (GET /groups/:id/photos), sin recorrer los demás mensajes
  index("gm_group_photo_idx").on(t.groupId, t.scheduledAt, t.id).where(sql`${t.photoKey} is not null`),
  // La cola del modelo: fotos sin revisar, de la más nueva a la más vieja
  index("gm_photo_explicit_queue_idx").on(t.createdAt).where(sql`${t.photoKey} is not null and ${t.photoExplicit} is null`),
  index("gm_audio_idx").on(t.audioKey).where(sql`${t.audioKey} is not null`),
  // publishDue (realtime.ts) busca cada segundo los mensajes en cola que ya tienen que salir: sin esto recorría
  // la tabla entera
  index("gm_due_idx").on(t.scheduledAt).where(sql`${t.status} = 'queued'`),
]);

/**
 * Encuesta: un mensaje de grupo cuya pregunta es el texto (body) del mensaje, con entre 2 y 5 opciones.
 * Sigue las reglas del mensaje: sale por la cola del antispam, se reporta y se borra igual. Si el mensaje se
 * borra, la encuesta y sus votos se borran con él. Ver apps/api/src/polls.ts.
 */
export const groupPoll = pgTable("group_poll", {
  messageId: text("message_id").primaryKey().references(() => groupMessage.id, { onDelete: "cascade" }),
  options: jsonb("options").$type<string[]>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Un voto por persona y encuesta; se puede cambiar. Nunca se muestra quién votó qué: solo los totales. */
export const groupPollVote = pgTable("group_poll_vote", {
  messageId: text("message_id").notNull().references(() => groupPoll.messageId, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  option: integer("option").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.messageId, t.userId] }), index("gpv_user_idx").on(t.userId)]);

// ---------- Mensajes privados ----------

export const conversation = pgTable("conversation", {
  id: text("id").primaryKey(),
  userA: text("user_a").notNull().references(() => user.id, { onDelete: "cascade" }), // siempre userA < userB
  userB: text("user_b").notNull().references(() => user.id, { onDelete: "cascade" }),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("conv_pair_idx").on(t.userA, t.userB), index("conv_user_b_idx").on(t.userB)]);

export const conversationSettings = pgTable("conversation_settings", {
  conversationId: text("conversation_id").notNull().references(() => conversation.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  muted: boolean("muted").notNull().default(false),
  clearedAt: timestamp("cleared_at", { withTimezone: true }),
}, (t) => [primaryKey({ columns: [t.userId, t.conversationId] }), index("conv_settings_conversation_idx").on(t.conversationId)]);

export const directMessage = pgTable("direct_message", {
  id: text("id").primaryKey(),
  idempotencyKey: text("idempotency_key"),
  conversationId: text("conversation_id").notNull().references(() => conversation.id, { onDelete: "cascade" }),
  senderId: text("sender_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  kind: text("kind").notNull().default("text"), // text | photo | album | album_revoked | album_expired
  // Identificador histórico del álbum, incluso después de borrarlo. Null en avisos anteriores a la columna.
  albumId: text("album_id"),
  // Cifrado en la base con DATA_KEY (ver src/crypt.ts). No se puede buscar por texto en la base.
  body: encryptedMessageText("body"),
  // Mensaje citado al responder (de la misma conversación). Sin FK a propósito:
  // si se borra el original, la cita queda huérfana y se muestra "Mensaje borrado".
  replyToId: text("reply_to_id"),
  // Historia a la que responde. Sin FK, como replyToId: cuando vence, la cita dice que ya no está.
  storyId: text("story_id"),
  photoKey: text("photo_key"),
  // Si la foto está hecha con IA (como photo.ai)
  photoAi: text("photo_ai"),
  // Foto temporal: se ve una sola vez y después se borra del servidor
  expiring: boolean("expiring").notNull().default(false),
  openedAt: timestamp("opened_at", { withTimezone: true }),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("dm_sender_idempotency_idx").on(t.senderId, t.idempotencyKey),
  index("dm_conv_idx").on(t.conversationId, t.createdAt),
  // /files/:key busca si el archivo es foto de un mensaje privado
  index("dm_photo_key_idx").on(t.photoKey),
  // Al borrar una cuenta se borran sus mensajes: sin esto había que recorrer la tabla entera
  index("dm_sender_idx").on(t.senderId),
  // Un solo aviso por álbum en cada conversación: el aviso muestra el estado actual y se actualiza en su
  // lugar en vez de duplicarse. Parcial: los mensajes comunes y los avisos viejos sin álbum quedan afuera
  // (Postgres trata los NULL como distintos, así que esos nunca chocan).
  uniqueIndex("dm_notice_album_idx")
    .on(t.conversationId, t.senderId, t.albumId)
    .where(sql`${t.kind} in ('album', 'album_revoked', 'album_expired') and ${t.albumId} is not null`),
]);

// ---------- Toques y reacciones ----------

/** Las reacciones que existen (los íconos están en apps/web/public/reacciones). */
export const REACTIONS = ["hola", "fuego", "rayo", "lengua", "ojitos", "ganas", "durazno", "corazon", "enamorado"] as const;
/** A los mensajes también se les puede reaccionar con risa (no es un toque). */
export const MESSAGE_REACTIONS = [...REACTIONS, "risa"] as const;
/** Las de Año Nuevo: la app las ofrece solo el 31/12 y el 1/1, y solo para mensajes. Se aceptan siempre, para poder sacarlas después. */
export const NEW_YEAR_REACTIONS = ["brindis", "destape", "fuegos", "doce"] as const;
/** Ya no se ofrecen (votación #346), pero siguen en mensajes y toques viejos: se aceptan para poder sacarlas. */
export const RETIRED_REACTIONS = ["chispa", "gotas"] as const;

/** Un toque: avisarle a alguien que te gusta, con una reacción. A diferencia de la estrella, la otra persona se entera. */
export const toque = pgTable("toque", {
  id: text("id").primaryKey(),
  fromId: text("from_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  toId: text("to_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  seenAt: timestamp("seen_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("toque_to_idx").on(t.toId, t.createdAt), index("toque_pair_idx").on(t.fromId, t.toId, t.createdAt)]);

/** Reacción a un mensaje (privado o de grupo). Una por persona por mensaje. */
export const reaction = pgTable("reaction", {
  messageId: text("message_id").notNull(),
  scope: text("scope").notNull(), // "dm" | "group"
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.messageId, t.userId] }), index("reaction_msg_idx").on(t.messageId), index("reaction_user_idx").on(t.userId)]);

// ---------- Moderación: permisos, apelaciones y registro ----------

/**
 * Permisos chicos del panel de moderación. Quien administra en general (ADMIN_USER_IDS / ADMIN_EMAILS en el
 * servidor) tiene todo; al resto se le dan de a uno desde el panel. Ver GRANTABLE_PERMISSIONS en staff.ts.
 */
export const staffPermission = pgTable("staff_permission", {
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  permission: text("permission").notNull(), // reports | sanctions | appeals… (ver staff.ts)
  grantedBy: text("granted_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.userId, t.permission] })]);

/**
 * Cuentas cuyos reportes dejaron de contar, por decisión de moderación (ver reportSpam.ts). Sus reportes siguen
 * entrando y se ven en el panel, pero no ocultan perfiles ni grupos, no mandan avisos urgentes, no suman personas
 * en las tarjetas y no alcanzan para una suspensión preventiva. A esa persona no se le dice nada.
 */
export const reportMute = pgTable("report_mute", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  mutedBy: text("muted_by").references(() => user.id, { onDelete: "set null" }),
  reason: text("reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Pedido de revisión de una suspensión, hecho desde la app por la persona suspendida. Uno por suspensión
 * (suspendedAt identifica cuál). Si la cuenta se borra, se borra con ella.
 */
export const appeal = pgTable("appeal", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  suspendedAt: timestamp("suspended_at", { withTimezone: true }).notNull(),
  // Copia del motivo y de quién suspendió, por si la suspensión cambia o se levanta
  suspendReason: text("suspend_reason"),
  suspendedBy: text("suspended_by"),
  body: text("body").notNull(),
  // Una sola ampliación mientras está abierta
  extra: text("extra"),
  extraAt: timestamp("extra_at", { withTimezone: true }),
  status: text("status").notNull().default("open"), // open | upheld | lifted
  response: text("response"),
  reviewedBy: text("reviewed_by").references(() => user.id, { onDelete: "set null" }),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("appeal_suspension_idx").on(t.userId, t.suspendedAt), index("appeal_status_idx").on(t.status, t.createdAt)]);

/** Registro de lo que hace moderación: quién, cuándo, sobre qué y por qué. Lo ve solo quien administra. */
export const modAction = pgTable("mod_action", {
  id: text("id").primaryKey(),
  actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  // Cuenta, grupo o reporte sobre el que se actuó (sin FK: el registro queda aunque se borren)
  targetId: text("target_id"),
  details: text("details"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("mod_action_created_idx").on(t.createdAt)]);

/**
 * Bloqueo de registro después de una suspensión grave (ver signupBlock.ts). No guarda el mail ni la IP: solo una huella
 * con clave. Cuenta mientras siga en pie la suspensión de `suspendedAt` (o si la cuenta se borró) y hasta `expiresAt`.
 */
export const signupBlock = pgTable("signup_block", {
  id: text("id").primaryKey(),
  // Al borrarse la cuenta queda en null y el bloqueo sigue
  userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
  suspendedAt: timestamp("suspended_at", { withTimezone: true }).notNull(),
  // "ip-pendiente": de una suspensión automática, todavía no cuenta (ver confirmSignupBlocks)
  kind: text("kind").$type<"email" | "ip" | "ip-pendiente">().notNull(),
  fingerprint: text("fingerprint").notNull(),
  // null: el del mail, que dura lo que la suspensión
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("signup_block_fingerprint_idx").on(t.fingerprint), index("signup_block_user_idx").on(t.userId)]);

/**
 * Mails mandados, para los topes (general por día y por dirección). No guarda la dirección: solo un hash.
 * Se borra lo de más de 2 días.
 */
export const mailLog = pgTable("mail_log", {
  id: text("id").primaryKey(),
  toHash: text("to_hash").notNull(),
  kind: text("kind").notNull(), // reset | account
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("mail_log_created_idx").on(t.createdAt), index("mail_log_to_idx").on(t.toHash, t.createdAt)]);

/**
 * Wrapped (ver wrapped.ts): quién ya votó en cada categoría, **sin qué votó**. Sirve para que nadie vote dos veces.
 * El voto se suma en wrappedTally, que no guarda quién lo dio. La clave empieza por edición y persona: es como se busca.
 */
export const wrappedBallot = pgTable("wrapped_ballot", {
  edition: text("edition").notNull(),
  categoryId: text("category_id").notNull(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.edition, t.userId, t.categoryId] })]);

/** Wrapped: los votos contados por opción, sin quién los dio. */
export const wrappedTally = pgTable("wrapped_tally", {
  edition: text("edition").notNull(),
  categoryId: text("category_id").notNull(),
  optionId: text("option_id").notNull(),
  votes: integer("votes").notNull().default(0),
}, (t) => [primaryKey({ columns: [t.edition, t.categoryId, t.optionId] })]);

/**
 * Buzón de sugerencias (ver suggestions.ts). A propósito no guarda quién lo mandó. Lo que se descarta se borra; de lo
 * que se publica en GitHub quedan el título y el link, sin el texto original. Lo que se pasa a devs (ver devs.ts) queda
 * con el título y el texto que dejó quien lo revisó.
 */
export const suggestion = pgTable("suggestion", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(), // error | mejora | idea
  // Cifrado: es texto libre y puede traer datos personales. null cuando ya se publicó.
  body: encryptedMessageText("body"),
  // Si el formulario le avisó a quien la mandó que la puede leer una IA. Sin eso no se pasa a devs.
  aiNotice: boolean("ai_notice").notNull().default(false),
  title: text("title"),
  url: text("url"),
  // Alguien del equipo la está publicando (ver publishSuggestion)
  claimedAt: timestamp("claimed_at", { withTimezone: true }),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  // Pasada a devs: cuándo, quién del equipo la está haciendo (no quién la mandó) y cuándo se terminó
  devAt: timestamp("dev_at", { withTimezone: true }),
  assigneeId: text("assignee_id").references(() => user.id, { onDelete: "set null" }),
  doneAt: timestamp("done_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("suggestion_pending_idx").on(t.createdAt).where(sql`${t.publishedAt} is null`)]);

/** La clave con la que el agente de IA de un dev entra a las sugerencias (ver devs.ts). Una por persona, dura un día; solo el hash. */
export const devKey = pgTable("dev_key", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  hash: text("hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * "Para ya" (ver paraYa.ts): quién avisó que está con ganas ahora. Dura media hora y se puede una vez por día.
 * Al terminar se borran el texto y las fotos; la fila queda hasta el día siguiente solo para contar el turno del día.
 */
export const paraYa = pgTable("para_ya", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  body: encryptedMessageText("body"),
});

export const paraYaPhoto = pgTable("para_ya_photo", {
  key: text("key").primaryKey(),
  userId: text("user_id").notNull().references(() => paraYa.userId, { onDelete: "cascade" }),
  ai: text("ai"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("para_ya_photo_user_idx").on(t.userId)]);

/** Números de la app, uno por día y siempre sumados: ni IDs ni nada de una persona (ver metrics.ts). */
export const metricDaily = pgTable("metric_daily", {
  day: date("day").primaryKey(), // la fecha de Argentina
  data: jsonb("data").$type<MetricsData>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Cuántas veces por día cada parte de la app rechazó, frenó, falló o tardó. Sin quién ni ningún ID (ver trips.ts). */
export const tripDaily = pgTable("trip_daily", {
  day: date("day").notNull(),
  route: text("route").notNull(), // "POST /users/:id/toques"
  total: integer("total").notNull(),
  rejected: integer("rejected").notNull(),
  limited: integer("limited").notNull(),
  failed: integer("failed").notNull(),
  slow: integer("slow").notNull(),
}, (t) => [primaryKey({ columns: [t.day, t.route] })]);

/** Cuántas veces por día cada pantalla tardó hasta tantos milisegundos en aparecer. Sin quién (ver timings.ts). */
export const timingDaily = pgTable("timing_daily", {
  day: date("day").notNull(),
  screen: text("screen").$type<TimedScreen>().notNull(),
  upTo: integer("up_to").notNull(), // uno de TIMING_STEPS
  times: integer("times").notNull(),
}, (t) => [primaryKey({ columns: [t.day, t.screen, t.upTo] })]);
