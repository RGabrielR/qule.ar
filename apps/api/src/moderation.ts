import { REPORT_REASONS, URGENT_REASONS, isMinorReason } from "@mortero/shared/reports";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db, schema } from "./db/index.js";
import { pushTo } from "./push.js";
import { notifyStaff } from "./staff.js";
import { deleteFileDurably } from "./deletions.js";
import { forgetFile } from "./fileCache.js";
import { reportCounts } from "./reportSpam.js";
import { extraPatterns, threshold } from "./moderationConfig.js";

const { report } = schema;

export { REPORT_REASONS, URGENT_REASONS };
export const isUrgent = (reason: string) => URGENT_REASONS.includes(reason);

/** Cuántas personas distintas tienen que reportar algo urgente para ocultar el perfil de la grilla. */
export const AUTO_HIDE_REPORTERS = threshold("autoHideReporters", 3);

/**
 * Aviso a moderación de un reporte urgente. Discreto, como todas las notificaciones: no dice quién ni por qué.
 * Si es por menor de edad, a la administración general le llega siempre, aunque haya apagado los avisos de moderación.
 */
export async function notifyModeratorsUrgent(reason: string) {
  await notifyStaff(
    "reports",
    { title: "Reporte urgente", body: "Abrí Moderación para revisarlo.", url: "/admin", tag: "reporte-urgente" },
    { ownersAlways: isMinorReason(reason) },
  );
}

/**
 * Perfiles ocultos de la grilla por precaución: tienen reportes urgentes abiertos de AUTO_HIDE_REPORTERS
 * personas distintas (cuyos reportes cuentan: ver reportSpam.ts). Vuelven a aparecer cuando moderación cierra esos reportes (descarta o actúa).
 * No es una suspensión: la cuenta sigue funcionando, solo deja de aparecer en "Cerca" y en las listas para invitar.
 */
export async function autoHiddenUsers(): Promise<Set<string>> {
  const rows = await db
    .select({ id: report.targetUserId })
    .from(report)
    // Los reportes de cuentas que moderación marcó como de mala fe no cuentan (ver reportSpam.ts)
    .where(and(eq(report.status, "open"), inArray(report.reason, [...URGENT_REASONS]), reportCounts))
    .groupBy(report.targetUserId)
    .having(sql`count(distinct ${report.reporterId}) >= ${AUTO_HIDE_REPORTERS}`);
  return new Set(rows.flatMap((r) => (r.id ? [r.id] : [])));
}

// ---------- Pruebas de los reportes ----------
// Un reporte guarda una copia del texto y la lista de archivos involucrados (evidenceKeys). Esos archivos no se
// borran mientras el reporte esté abierto o haya terminado en una medida, aunque se desenvíe el mensaje, se borre
// la foto o la cuenta. Ley 25.326, art. 16 inc. 5: la supresión no procede si perjudica derechos de terceros
// o hay obligación legal de conservar. Si moderación descarta el reporte, la copia se libera y se borra.

export const KEPT = ["open", "actioned"];

/** ¿Este archivo es prueba de algún reporte abierto o que terminó en una medida? */
export async function isEvidence(key: string): Promise<boolean> {
  const [r] = await db.select({ id: report.id }).from(report)
    .where(and(inArray(report.status, KEPT), sql`${report.evidenceKeys} @> ${JSON.stringify([key])}::jsonb`))
    .limit(1);
  return Boolean(r);
}

/** Borra un archivo, salvo que sea prueba de un reporte (en ese caso queda guardado para moderación). */
export async function deleteImageUnlessEvidence(key: string) {
  // Si quedó como prueba, desde ahora solo la ve moderación
  forgetFile(key);
  if (await isEvidence(key)) return;
  await deleteFileDurably(key, "contenido borrado");
}

/** ¿El archivo lo sigue usando algo vivo (un mensaje, una foto de perfil/álbum o la foto de un grupo)? */
async function stillInUse(key: string) {
  const [m] = await db.select({ id: schema.directMessage.id }).from(schema.directMessage)
    .where(eq(schema.directMessage.photoKey, key)).limit(1);
  if (m) return true;
  const [gm] = await db.select({ id: schema.groupMessage.id }).from(schema.groupMessage)
    .where(or(eq(schema.groupMessage.photoKey, key), eq(schema.groupMessage.audioKey, key))).limit(1);
  if (gm) return true;
  const [pq] = await db.select({ key: schema.paraYaPhoto.key }).from(schema.paraYaPhoto).where(eq(schema.paraYaPhoto.key, key)).limit(1);
  if (pq) return true;
  const [p] = await db.select({ id: schema.photo.id }).from(schema.photo)
    .where(or(eq(schema.photo.key, key), eq(schema.photo.posterKey, key))).limit(1);
  if (p) return true;
  const [g] = await db.select({ id: schema.group.id }).from(schema.group).where(eq(schema.group.photoKey, key)).limit(1);
  if (g) return true;
  const [s] = await db.select({ id: schema.story.id }).from(schema.story).where(eq(schema.story.key, key)).limit(1);
  return Boolean(s);
}

/** Al descartar reportes: se borra la copia del texto y los archivos que ya nadie usa ni son prueba de otro reporte. */
export async function releaseEvidence(reportIds: string[]) {
  if (!reportIds.length) return;
  const rows = await db.select({ keys: report.evidenceKeys, capture: report.captureKey }).from(report).where(inArray(report.id, reportIds));
  await db.update(report).set({ messageBody: null, evidenceKeys: [], captureKey: null, photoMatch: null }).where(inArray(report.id, reportIds));
  for (const { capture } of rows) {
    if (capture) await deleteFileDurably(capture, "captura de reporte descartado");
  }
  for (const key of new Set(rows.flatMap((r) => r.keys))) {
    if (!(await isEvidence(key)) && !(await stillInUse(key))) await deleteFileDurably(key, "prueba de reporte descartada");
  }
}

// ---------- Grupos ----------

/** Grupos ocultos del listado por precaución: reportes urgentes abiertos de AUTO_HIDE_REPORTERS personas distintas. */
export async function autoHiddenGroups(): Promise<Set<string>> {
  const rows = await db
    .select({ id: report.groupId })
    .from(report)
    .where(and(eq(report.status, "open"), inArray(report.reason, [...URGENT_REASONS]), sql`${report.groupId} is not null`, reportCounts))
    .groupBy(report.groupId)
    .having(sql`count(distinct ${report.reporterId}) >= ${AUTO_HIDE_REPORTERS}`);
  return new Set(rows.flatMap((r) => (r.id ? [r.id] : [])));
}

/** ¿El grupo es prueba de algún reporte (el grupo en sí o un mensaje suyo)? Entonces no se borra: se da de baja. */
export async function groupIsEvidence(groupId: string): Promise<boolean> {
  const [r] = await db.select({ id: report.id }).from(report)
    .where(and(
      inArray(report.status, KEPT),
      or(
        eq(report.groupId, groupId),
        and(eq(report.messageKind, "group"),
          sql`${report.messageId} in (select id from ${schema.groupMessage} where ${schema.groupMessage.groupId} = ${groupId})`),
      ),
    ))
    .limit(1);
  return Boolean(r);
}

/** Días que un grupo dado de baja queda guardado como prueba antes de borrarse del todo. */
export const REMOVED_GROUP_DAYS = 90;

/** Borra del todo los grupos dados de baja hace más de REMOVED_GROUP_DAYS (sus reportes conservan la copia). */
export async function purgeRemovedGroups() {
  const { group, groupMessage } = schema;
  const gone = await db.transaction(async (tx) => {
    const groups = await tx.select({ id: group.id, photoKey: group.photoKey }).from(group)
      .where(sql`${group.removedAt} < now() - make_interval(days => ${REMOVED_GROUP_DAYS})`).for("update");
    if (!groups.length) return { groups, attachments: [] };
    const ids = groups.map(({ id }) => id);
    const attachments = await tx.select({ photo: groupMessage.photoKey, audio: groupMessage.audioKey }).from(groupMessage).where(inArray(groupMessage.groupId, ids));
    await tx.delete(group).where(inArray(group.id, ids));
    return { groups, attachments };
  });
  for (const { photo, audio } of gone.attachments) {
    if (photo) await deleteImageUnlessEvidence(photo);
    if (audio) await deleteImageUnlessEvidence(audio);
  }
  for (const g of gone.groups) if (g.photoKey) await deleteImageUnlessEvidence(g.photoKey);
}

// ---------- Alertas automáticas: señales de menores en nombres y descripciones ----------
// No borran ni ocultan nada: crean un reporte urgente para que una persona lo revise. Ver docs/MODERACION.md.

/** Una señal: el patrón y, si hace falta, cuándo no cuenta según lo que hay antes y después del fragmento. */
type Signal = { re: RegExp; unless?: (before: string, after: string) => boolean };

/** "no menores", "sin menores", "nada de menores": la palabra aparece para decir lo contrario. */
const NEGATED = /\b(?:no|sin|ni|nada de)\s+(?:\S+\s+){0,2}$/;
/** "menores a 40", "menor de 30": una edad adulta después. "menores de 18" sí cuenta. */
const ADULT_AGE_AFTER = (after: string) => {
  const m = /^\s*(?:a|de|que)\s+(\d{2})\b/.exec(after);
  return Boolean(m && Number(m[1]) >= 19);
};

const MINOR_SIGNALS: Signal[] = [
  // Las que suma la configuración privada de esta instancia (moderationConfig.ts)
  ...extraPatterns("minorSignals"),
  { re: /(?:^|[^\d+])[-−]\s?18\b/ }, // "-18"
  { re: /\+\s?1[0-7]\b/ }, // "+14", "+16" (el "+18" de adultos no cuenta)
  { re: /\b1[0-7]\s?(?:anos|anitos)\b|\b1[0-7]a\b/ }, // "15 años", "16a" (pero no "de 15 a 18", que es un horario)
  { re: /\bsub\s?-?\s?1[0-8]\b/ }, // "sub 18", "sub-16"
  // Sin uso inocente en una app de citas: siempre cuentan
  { re: /\bmenorcit[oa]s?\b/ },
  { re: /\bteens?\b/ },
  // "menores", "menor de edad": salvo negados ("no menores") o con una edad adulta ("menores a 40")
  { re: /\bmenor(?:es)?(?:\s+de\s+edad)?\b/, unless: (before, after) => NEGATED.test(before) || ADULT_AGE_AFTER(after) },
  // "secundaria", "liceo": solo como estudiante ("voy a la secundaria", "estoy en el liceo", "termino el secundario"),
  // no "perfil secundario" ni "exalumnos del liceo"
  { re: /\b(?:voy a|vamos a|estoy en|estamos en|estudio en|sigo en|ando en|curso|cursando|termino|terminando)\s+(?:\S+\s+){0,3}?(?:secundari[oa]|liceo)\b/ },
];

/** El primer fragmento que dispara alguna señal, o null. Revisa todas las apariciones, no solo la primera. */
function findSignal(text: string, signals: Signal[]): string | null {
  for (const { re, unless } of signals) {
    for (const m of text.matchAll(new RegExp(re.source, re.flags.replace("g", "") + "g"))) {
      if (unless?.(text.slice(0, m.index), text.slice(m.index + m[0].length))) continue;
      return m[0].trim();
    }
  }
  return null;
}

/** Devuelve el fragmento que dispara la alerta, o null. Ignora mayúsculas y tildes. */
export function minorSignal(text: string | null | undefined): string | null {
  if (!text) return null;
  return findSignal(text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""), MINOR_SIGNALS);
}

export const AUTO_DETAILS_PREFIX = "Alerta automática";

/**
 * Revisa un texto y, si hay señales de menores, crea un reporte urgente sin persona que lo mande (reporterId null).
 * No duplica: si ya hay una alerta abierta para ese perfil o grupo, no crea otra.
 */
export async function checkMinorSignals(
  target: { userId: string; name: string } | { groupId: string; name: string },
  fields: Record<string, string | null | undefined>,
) {
  let hit: string | null = null;
  let where = "";
  for (const [label, value] of Object.entries(fields)) {
    hit = minorSignal(value);
    if (hit) { where = label; break; }
  }
  if (!hit) return;
  const isGroup = "groupId" in target;
  // No repite: si hay una alerta abierta, o una ya resuelta con el mismo texto (por ejemplo, descartada), no crea otra
  const text = Object.values(fields).filter(Boolean).join("\n");
  // La copia del texto está cifrada: se trae y se compara acá (son pocas alertas por persona o grupo)
  const prev = await db.select({ status: report.status, body: report.messageBody }).from(report)
    .where(and(
      sql`${report.reporterId} is null`,
      sql`${report.details} like ${AUTO_DETAILS_PREFIX + "%"}`,
      isGroup ? eq(report.groupId, target.groupId) : eq(report.targetUserId, target.userId),
    ));
  if (prev.some((r) => r.status === "open" || r.body === text)) return;
  await db.insert(report).values({
    id: crypto.randomUUID(),
    reporterId: null,
    targetUserId: isGroup ? null : target.userId,
    groupId: isGroup ? target.groupId : null,
    reason: "menor de edad",
    details: `${AUTO_DETAILS_PREFIX}: «${hit}» en ${where}.`,
    targetName: target.name,
    messageBody: text,
  });
  await notifyModeratorsUrgent("menor de edad");
}

/** Lo que dice la alerta de underageCorrection. También es lo que cierra la corrección (ver underageCorrectionTried). */
const AGE_FIX_DETAILS = `${AUTO_DETAILS_PREFIX}: al corregir una edad imposible`;

/**
 * ¿Ya intentó corregir una edad imposible con una fecha de menos de 18? Se compara después de leer, sin buscar en la
 * base, para que sirva también si `details` se guarda cifrado. Son pocas alertas por persona.
 */
export async function underageCorrectionTried(userId: string, reader: Pick<typeof db, "select"> = db) {
  const rows = await reader.select({ details: report.details }).from(report)
    .where(and(eq(report.targetUserId, userId), eq(report.reason, "menor de edad"), sql`${report.reporterId} is null`));
  return rows.some((r) => r.details?.startsWith(AGE_FIX_DETAILS));
}

/**
 * Alguien con una edad imposible (por ejemplo, 1910) puso al corregirla una fecha de menos de 18: puede ser menor de
 * verdad. Deja un reporte urgente para que lo mire una persona. No dice la fecha, alcanza con la edad.
 */
export async function reportUnderageCorrection(target: { userId: string; name: string }, age: number, writer: Pick<typeof db, "insert"> = db) {
  await writer.insert(report).values({
    id: crypto.randomUUID(), reporterId: null, targetUserId: target.userId, reason: "menor de edad",
    details: `${AGE_FIX_DETAILS}, puso una fecha que da ${age} años.`, targetName: target.name,
  });
}

// ---------- Nombres y descripciones de grupos que no se permiten ----------
// Un grupo no se puede crear ni editar con un nombre o una descripción que apunte a menores, a vender cosas o
// servicios (incluidos masajes y servicios sexuales) o a llevar gente a Telegram o Zangi. Ver los Términos (punto 4)
// y docs/MODERACION.md.
// Las drogas no se filtran por palabras: hablar de consumo cuidado y de reducción de daños está permitido.
// Vender u ofrecer drogas se reporta a mano ("venta o drogas").

type ForbiddenKind = "menores" | "venta" | "servicios" | "cruising" | "otras apps";

/**
 * Telegram y Zangi: quien estafa o busca menores suele sacar a la gente de qule.ar hacia esas apps, donde no hay
 * moderación ni reportes. Se frena el nombre de la app y sus links ("t.me/…", "tg://…"), con o sin tilde o espacios.
 * Esta lista la usan los nombres de grupo y los mensajes de los grupos (ver offPlatformSignal).
 */
const OFF_PLATFORM: Signal[] = [
  // "telegram", "telegran", "telgram", "telegram.me" o "telegram.dog", pero no "telegrama"
  { re: /\btele?gr[ae][mn](?!as?\b)\w*/ },
  { re: /\bt\s?\.\s?me\s?\/\s?[\w+]/ }, // "t.me/grupo", "t . me/+abc"
  { re: /\btg:\/\// }, // "tg://join?…"
  { re: /\bzang[iy](?!ef)\w*/ }, // "zangi", "zangy", "zangi.com", pero no "Zangief"
];

const FORBIDDEN_GROUP: { kind: ForbiddenKind; message: string; patterns: Signal[] }[] = [
  {
    kind: "menores",
    message: "No se pueden crear grupos que sugieran menores de edad. qule.ar es solo para mayores de 18.",
    patterns: MINOR_SIGNALS,
  },
  {
    kind: "servicios",
    message: "No se pueden crear grupos para ofrecer masajes, acompañantes ni servicios sexuales.",
    patterns: [/\bmasaj\w*/, /\bescorts?\b/, /\bacompanantes?\b/, /\bprepagos?\b/, /\btrabajo sexual\b/, /\bservicios? sexual\w*/].map((re) => ({ re } as Signal)).concat(extraPatterns("groupServices")),
  },
  {
    kind: "venta",
    message: "Los grupos no pueden ser para vender ni comprar cosas o servicios.",
    patterns: [
      /\bvend(?:o|e|emos|en|er|edor\w*)\b/, /\bventas?\b/, /\bcompr(?:o|amos|a y venta)\b/, /\bprecios?\b/,
      /\$\s?\d/, /\bofertas?\b/, /\bcobr(?:o|amos)\b/, /\bdelivery\b/, /\bstock\b/, /\bmayorista\w*/,
    ].map((re) => ({ re } as Signal)).concat(extraPatterns("groupSale")),
  },
  {
    // Convocatorias explícitas a sexo en lugares donde terceros lo pueden ver sin querer (Código Penal, art. 129: más
    // grave si lo pueden ver menores). Se mira la conducta, no la palabra: "cruising" solo no bloquea, porque también
    // puede ser ir a un sauna o a un bar. Ver docs/MODERACION.md y la discusión #270.
    kind: "cruising",
    message: "No se pueden crear grupos para organizar encuentros sexuales en lugares donde otras personas los puedan ver sin querer (vía pública, plazas, baños públicos, transporte).",
    patterns: [
      /\b(?:sexo|garch\w*|coger|cogida\w*)\s+en\s+(?:la\s+|el\s+|los\s+|las\s+)?(?:via publica|calle|plazas?|parques?|playas?|banos? publicos?|estaciones?|trenes?|bosques?)\b/,
    ].map((re) => ({ re } as Signal)).concat(extraPatterns("groupPublicSex")),
  },
  {
    kind: "otras apps",
    message: "Los grupos no pueden ser para llevar gente a Telegram o Zangi. Por ahí llegan muchas estafas.",
    patterns: OFF_PLATFORM.concat(extraPatterns("offPlatform")),
  },
];

const normalize = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Si el nombre o la descripción de un grupo no se permite, devuelve el tipo, el fragmento y el mensaje para mostrar. */
export function forbiddenGroupText(...texts: (string | null | undefined)[]) {
  for (const raw of texts) {
    if (!raw) continue;
    const t = normalize(raw);
    for (const rule of FORBIDDEN_GROUP) {
      const hit = findSignal(t, rule.patterns) ?? findSignal(raw.toLowerCase(), rule.patterns);
      if (hit) return { kind: rule.kind, hit, message: rule.message };
    }
  }
  return null;
}

export const OFF_PLATFORM_MESSAGE = "Por seguridad, en los grupos no se puede hablar de Telegram ni de Zangi, ni pasar sus links. Si alguien te quiso estafar por ahí, reportá su perfil o su mensaje.";

/** Si un mensaje de grupo nombra Telegram o Zangi, o trae uno de sus links, devuelve el fragmento. Si no, null. */
export function offPlatformSignal(...texts: (string | null | undefined)[]): string | null {
  const patterns = OFF_PLATFORM.concat(extraPatterns("offPlatform"));
  for (const raw of texts) {
    if (!raw) continue;
    const hit = findSignal(normalize(raw), patterns);
    if (hit) return hit;
  }
  return null;
}

/** Quien intentó crear o editar un grupo que sugiere menores: alerta urgente sobre esa persona (una sola mientras esté abierta). */
export async function reportMinorGroupAttempt(user: { id: string; name: string }, hit: string, text: string) {
  // No repite: si ya hay una alerta abierta por esto sobre la misma persona, no crea otra en cada intento
  const [dup] = await db.select({ id: report.id }).from(report)
    .where(and(
      sql`${report.reporterId} is null`,
      eq(report.targetUserId, user.id),
      eq(report.status, "open"),
      sql`${report.details} like ${AUTO_DETAILS_PREFIX + ": intentó crear o editar un grupo%"}`,
    ))
    .limit(1);
  if (dup) return;
  await db.insert(report).values({
    id: crypto.randomUUID(),
    reporterId: null,
    targetUserId: user.id,
    reason: "menor de edad",
    details: `${AUTO_DETAILS_PREFIX}: intentó crear o editar un grupo con «${hit}».`,
    targetName: user.name,
    messageBody: text,
  });
  await notifyModeratorsUrgent("menor de edad");
}

/**
 * Revisa los grupos que ya existen con las mismas reglas y manda a moderación los que no cumplen. Corre al arrancar.
 * No repite: si ya hay una alerta automática con el mismo texto para ese grupo (abierta o resuelta), no crea otra.
 */
export async function scanExistingGroups() {
  const rows = await db.select().from(schema.group)
    .where(and(sql`${schema.group.removedAt} is null`, eq(schema.group.isGeneral, false)));
  for (const g of rows) {
    const bad = forbiddenGroupText(g.name, g.description);
    if (!bad) continue;
    const text = [g.name, g.description].filter(Boolean).join("\n");
    // La copia del texto está cifrada: se compara después de leerla
    const prev = await db.select({ body: report.messageBody }).from(report)
      .where(and(eq(report.groupId, g.id), sql`${report.reporterId} is null`));
    if (prev.some((r) => r.body === text)) continue;
    await db.insert(report).values({
      id: crypto.randomUUID(),
      reporterId: null,
      groupId: g.id,
      reason: bad.kind === "menores" ? "menor de edad" : bad.kind === "cruising" || bad.kind === "otras apps" ? "otro" : "venta o drogas",
      details: `${AUTO_DETAILS_PREFIX}: «${bad.hit}» en un grupo creado antes de las reglas nuevas.`,
      targetName: g.name,
      messageBody: text,
    });
    if (bad.kind === "menores") await notifyModeratorsUrgent("menor de edad");
  }
}
