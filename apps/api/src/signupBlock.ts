// Que quien fue suspendido por algo grave no vuelva a registrarse enseguida con otra cuenta.
//
// Al suspender sin plazo (las permanentes, las preventivas por posible menor de edad y las automáticas por reportes) se
// guardan las IP de sus sesiones abiertas y su mail. Mientras tanto, no se puede crear una cuenta nueva con ese mail ni,
// durante IP_BLOCK_DAYS días, desde esas IP. Lo recomendó el abogado.
//
// - No se guarda la IP ni el mail en sí: una huella (HMAC con una clave derivada de DATA_KEY). Sirve para reconocerlos,
//   pero quien vea la base no puede sacar cuáles son, ni probar las 4.000 millones de IPv4 posibles sin la clave.
// - La IP vence a los IP_BLOCK_DAYS días: en Argentina muchos celulares comparten la misma IP (CGNAT de los datos
//   móviles), y un bloqueo largo dejaría afuera a gente que no hizo nada. Por eso tampoco frena a nadie que ya tiene
//   cuenta: solo crear una nueva.
// - Si se levanta la suspensión (reactivación, revisión, verificación de edad, lo que sea), deja de valer sola: cada
//   bloqueo lleva la fecha de su suspensión y solo cuenta mientras esa siga en pie. Si la cuenta se borra, el mail sigue
//   bloqueado y la IP hasta que venza.
import { createHmac } from "node:crypto";
import { and, eq, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { dataKey } from "./crypt.js";
import { db, schema } from "./db/index.js";

const { profile, session, signupBlock, user } = schema;

/** Cuánto dura el bloqueo por IP. */
export const IP_BLOCK_DAYS = 30;

type Reader = Pick<typeof db, "select" | "insert" | "delete">;

let key: Buffer | undefined;
/** Huella de un mail o una IP ya normalizados. La clave sale de DATA_KEY, para no sumar otra variable. */
function fingerprint(kind: "email" | "ip", value: string) {
  key ??= createHmac("sha256", dataKey()).update("bloqueo-de-registro").digest();
  return createHmac("sha256", key).update(`${kind}:${value}`).digest("hex");
}

/** Mail en minúsculas y sin el "+algo" (ana+otra@gmail.com es el mismo buzón que ana@gmail.com). */
export function normalizeEmail(email: string) {
  const [local, domain] = email.trim().toLowerCase().split("@");
  return domain ? `${local.split("+")[0]}@${domain}` : local;
}

/**
 * IPv4 tal cual. IPv6: el bloque /64, porque cada conexión tiene millones de direcciones y cambiar de una a otra es
 * gratis. Una IPv4 escrita como IPv6 (::ffff:1.2.3.4) cuenta como IPv4.
 */
export function normalizeIp(raw: string): string | null {
  const ip = raw.trim().toLowerCase();
  if (!ip) return null;
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return mapped[1];
  if (!ip.includes(":")) return /^\d+\.\d+\.\d+\.\d+$/.test(ip) ? ip : null;
  const [head, tail] = ip.split("::");
  if (ip.split("::").length > 2) return null;
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return `${groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":")}::/64`;
}

/**
 * Al suspender sin plazo: guarda las huellas del mail y de las IP de sus sesiones. Hay que llamarla antes de cerrarle las
 * sesiones, que es de donde salen las IP. Si ya tenía bloqueos de una suspensión anterior, los reemplaza.
 */
export async function blockSignups(userId: string, suspendedAt: Date, reader: Reader = db) {
  const [u] = await reader.select({ email: user.email }).from(user).where(eq(user.id, userId));
  if (!u) return;
  const sessions = await reader.select({ ip: session.ipAddress }).from(session).where(and(eq(session.userId, userId), isNotNull(session.ipAddress)));
  const ips = new Set(sessions.flatMap((s) => normalizeIp(s.ip ?? "") ?? []));
  const expiresAt = new Date(suspendedAt.getTime() + IP_BLOCK_DAYS * 86_400_000);
  await reader.delete(signupBlock).where(eq(signupBlock.userId, userId));
  await reader.insert(signupBlock).values([
    { id: crypto.randomUUID(), userId, suspendedAt, kind: "email" as const, fingerprint: fingerprint("email", normalizeEmail(u.email)), expiresAt: null },
    ...[...ips].map((ip) => ({ id: crypto.randomUUID(), userId, suspendedAt, kind: "ip" as const, fingerprint: fingerprint("ip", ip), expiresAt })),
  ]);
}

/** Un bloqueo cuenta si no venció y su suspensión sigue en pie (o la cuenta ya no existe). */
const stillValid = and(
  or(isNull(signupBlock.expiresAt), sql`${signupBlock.expiresAt} > statement_timestamp()`),
  or(isNull(signupBlock.userId), sql`exists (select 1 from ${profile} where ${profile.userId} = ${signupBlock.userId}
    and ${profile.suspendedAt} = ${signupBlock.suspendedAt} and ${profile.suspendedUntil} is null)`),
);

/** Si no se puede crear una cuenta con este mail o desde esta IP. */
export async function isSignupBlocked(email: string, ip: string | null | undefined) {
  const prints = [fingerprint("email", normalizeEmail(email))];
  const net = ip ? normalizeIp(ip) : null;
  if (net) prints.push(fingerprint("ip", net));
  const [hit] = await db.select({ id: signupBlock.id }).from(signupBlock)
    .where(and(inArray(signupBlock.fingerprint, prints), stillValid)).limit(1);
  return Boolean(hit);
}

/** Borra los bloqueos vencidos y los de suspensiones que ya se levantaron. Corre cada tanto. */
export async function sweepSignupBlocks(): Promise<number> {
  const gone = await db.delete(signupBlock)
    .where(or(lte(signupBlock.expiresAt, sql`statement_timestamp()`), sql`not (${stillValid})`))
    .returning({ id: signupBlock.id });
  return gone.length;
}
