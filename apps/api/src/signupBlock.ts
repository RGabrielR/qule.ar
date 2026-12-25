// Que quien fue suspendido por algo grave no vuelva a registrarse enseguida con otra cuenta. Lo recomendó el abogado.
//
// Al suspender sin plazo se guardan su mail y las IP de sus sesiones abiertas:
// - El mail no se puede usar para crear otra cuenta mientras dure la suspensión.
// - Las IP, durante IP_BLOCK_DAYS días, solo si la suspensión la decidió una persona del equipo: la permanente o la
//   preventiva por posible menor. En la automática por reportes (podría ser un ataque de varias cuentas) quedan en
//   espera, y cuentan recién cuando alguien del equipo la mantiene (confirmSignupBlocks).
//
// - No se guarda la IP ni el mail en sí: una huella (HMAC con una clave derivada de DATA_KEY). Sirve para reconocerlos,
//   pero quien vea la base no puede sacar cuáles son, ni probar las 4.000 millones de IPv4 posibles sin la clave.
// - El bloqueo por IP es corto porque en Argentina muchos celulares comparten la misma IP (CGNAT de los datos móviles).
//   Por eso tampoco frena a nadie que ya tiene cuenta: solo crear una nueva.
// - Si se levanta la suspensión, se borra en el momento (releaseSignupBlocks). Por las dudas, cada bloqueo lleva la
//   fecha de su suspensión y solo cuenta mientras esa siga en pie. Si la cuenta se borra suspendida, el mail sigue
//   bloqueado y la IP hasta que venza.
// - Un error acá nunca frena la suspensión: se anota en el log y sigue.
import { createHmac } from "node:crypto";
import { and, eq, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { dataKey } from "./crypt.js";
import { db, schema } from "./db/index.js";

const { profile, session, signupBlock, user } = schema;

/** Cuánto dura el bloqueo por IP. */
export const IP_BLOCK_DAYS = 7;
/** Cuánto esperan las IP de una suspensión automática a que alguien del equipo la mantenga. */
export const PENDING_IP_DAYS = 30;
const DAY = 86_400_000;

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
  if (ip.split("::").length > 2) return null;
  const [head, tail] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return `${groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":")}::/64`;
}

/**
 * Al suspender sin plazo: guarda las huellas del mail y de las IP de sus sesiones. Hay que llamarla antes de cerrarle las
 * sesiones, que es de donde salen las IP. `ip`: "now" si la decidió una persona, "pending" si fue automática.
 * Si ya tenía bloqueos de una suspensión anterior, los reemplaza. Nunca falla: si algo sale mal, lo anota y sigue.
 */
export async function blockSignups(userId: string, suspendedAt: Date, { ip }: { ip: "now" | "pending" }) {
  try {
    await db.transaction(async (tx) => {
      const [u] = await tx.select({ email: user.email }).from(user).where(eq(user.id, userId));
      if (!u) return;
      const sessions = await tx.select({ ip: session.ipAddress }).from(session).where(and(eq(session.userId, userId), isNotNull(session.ipAddress)));
      const nets = new Set(sessions.flatMap((s) => normalizeIp(s.ip ?? "") ?? []));
      const kind = ip === "now" ? "ip" as const : "ip-pendiente" as const;
      const expiresAt = new Date(suspendedAt.getTime() + (ip === "now" ? IP_BLOCK_DAYS : PENDING_IP_DAYS) * DAY);
      await tx.delete(signupBlock).where(eq(signupBlock.userId, userId));
      await tx.insert(signupBlock).values([
        { id: crypto.randomUUID(), userId, suspendedAt, kind: "email" as const, fingerprint: fingerprint("email", normalizeEmail(u.email)), expiresAt: null },
        ...[...nets].map((net) => ({ id: crypto.randomUUID(), userId, suspendedAt, kind, fingerprint: fingerprint("ip", net), expiresAt })),
      ]);
    });
  } catch (e) {
    console.error("No se pudo guardar el bloqueo de registro", userId, e);
  }
}

/** Alguien del equipo mantuvo una suspensión automática: sus IP empiezan a contar, por IP_BLOCK_DAYS días desde ahora. */
export async function confirmSignupBlocks(userId: string) {
  try {
    await db.update(signupBlock).set({ kind: "ip", expiresAt: new Date(Date.now() + IP_BLOCK_DAYS * DAY) })
      .where(and(eq(signupBlock.userId, userId), eq(signupBlock.kind, "ip-pendiente")));
  } catch (e) {
    console.error("No se pudo confirmar el bloqueo de registro", userId, e);
  }
}

/** Se levantó la suspensión: el bloqueo se borra en el momento. */
export async function releaseSignupBlocks(userId: string) {
  try {
    await db.delete(signupBlock).where(eq(signupBlock.userId, userId));
  } catch (e) {
    console.error("No se pudo borrar el bloqueo de registro", userId, e);
  }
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
    .where(and(inArray(signupBlock.kind, ["email", "ip"]), inArray(signupBlock.fingerprint, prints), stillValid)).limit(1);
  return Boolean(hit);
}

/**
 * Borra los bloqueos vencidos y los de suspensiones que ya no están en pie. Corre cada tanto, y antes de borrar una
 * cuenta (`userId`), para que un bloqueo que ya no correspondía no quede para siempre sin dueño.
 */
export async function sweepSignupBlocks(userId?: string): Promise<number> {
  const gone = await db.delete(signupBlock)
    .where(and(
      userId ? eq(signupBlock.userId, userId) : undefined,
      or(lte(signupBlock.expiresAt, sql`statement_timestamp()`), sql`not (${stillValid})`),
    ))
    .returning({ id: signupBlock.id });
  return gone.length;
}
