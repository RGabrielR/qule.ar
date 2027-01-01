// Quién puede hacer qué en el panel de moderación.
//
// - Administración general: las cuentas de ADMIN_USER_IDS (o ADMIN_EMAILS, solo con el mail verificado), en la
//   configuración del servidor. Pueden todo: además de lo de abajo, dar de baja grupos, ver el registro y
//   dar y sacar permisos.
// - Permisos chicos, que la administración general da desde el panel, de a uno:
//   · reports: revisar reportes, descartarlos y borrar el mensaje reportado.
//     Ante un reporte abierto por menor de edad, también suspender de forma preventiva (la revisa alguien con sanctions).
//     Ante cualquier otro reporte abierto de otra persona, suspender por un plazo corto (hasta SHORT_SUSPENSION_DAYS días).
//   · sanctions: suspender y reactivar cuentas.
//   · appeals: revisar pedidos de revisión de suspensiones (mantener o levantar la medida).
//   · photoVerification: verificar fotos de los reportes junto con el permiso reports.
//   · suggestions: publicar o descartar lo que llega al buzón de sugerencias. Leerlo, puede cualquiera del equipo.
//     Nadie ve quién las mandó: no se guarda.
//   · metrics (Números): ver los números de la app, siempre sumados (ver metrics.ts). Es para quienes desarrollan:
//     no abre el panel de moderación ni muestra datos de nadie.
//   · dev: tomar las sugerencias que el equipo ya revisó y pasó a devs (ver devs.ts). No entra a Moderación ni lee el
//     buzón sin revisar. Con este solo permiso, la cuenta se modera como la de cualquiera.
// Nadie con permisos chicos ve mails, IPs ni datos de salud, ni puede tocar grupos o permisos.
import { eq, inArray, sql } from "drizzle-orm";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { db, schema } from "./db/index.js";
import { env } from "./env.js";
import type { AppEnv } from "./lib.js";
import { pushTo } from "./push.js";

/** Los de moderación: cualquiera de estos abre el panel. */
export const MODERATION_PERMISSIONS = ["reports", "sanctions", "appeals", "photoVerification", "suggestions"] as const;
export const METRICS_PERMISSION = "metrics";
export const DEV_PERMISSION = "dev";
/** Todo lo que se puede dar desde el panel. Números y Devs no son de moderación: no abren el panel. */
export const GRANTABLE_PERMISSIONS = [...MODERATION_PERMISSIONS, METRICS_PERMISSION, DEV_PERMISSION] as const;
export type StaffPermission = (typeof GRANTABLE_PERMISSIONS)[number];
export type Access = StaffPermission | "owner";

const { staffPermission, user, modAction } = schema;

type U = { id: string; email: string; emailVerified: boolean };

/** Administración general (desde la configuración del servidor, no desde la base). */
export const isOwner = (u: U) =>
  env.ADMIN_USER_IDS.includes(u.id) || (u.emailVerified && env.ADMIN_EMAILS.includes(u.email.toLowerCase()));

/** Todo lo que puede esta cuenta. Al panel de moderación entra si `moderates`. */
export async function accessFor(u: U): Promise<Access[]> {
  if (isOwner(u)) return ["owner", ...GRANTABLE_PERMISSIONS];
  const rows = await db.select({ p: staffPermission.permission }).from(staffPermission).where(eq(staffPermission.userId, u.id));
  return GRANTABLE_PERMISSIONS.filter((p) => rows.some((r) => r.p === p));
}

/**
 * Si es parte del equipo de moderación. Tener solo Números o Devs no cuenta: a esas cuentas se las modera como a
 * cualquiera. A quien modera no lo puede suspender el resto del equipo ni la app sola.
 */
export const moderates = (access: Access[]) => access.includes("owner") || MODERATION_PERMISSIONS.some((p) => access.includes(p));

export const can = async (u: U, a: Access) => (await accessFor(u)).includes(a);

/** Las cuentas con administración general (las de la configuración del servidor, con el mail verificado). */
export async function ownerIds(): Promise<string[]> {
  const ids = new Set(env.ADMIN_USER_IDS);
  if (env.ADMIN_EMAILS.length) {
    const rows = await db.select({ id: user.id, verified: user.emailVerified }).from(user)
      .where(inArray(sql`lower(${user.email})`, env.ADMIN_EMAILS));
    for (const r of rows) if (r.verified) ids.add(r.id);
  }
  return [...ids];
}

/** Quiénes tienen un permiso (incluye la administración general). Para avisar de reportes urgentes. */
export async function staffIdsWith(p: StaffPermission): Promise<string[]> {
  const ids = new Set(await ownerIds());
  const granted = await db.select({ id: staffPermission.userId }).from(staffPermission).where(eq(staffPermission.permission, p));
  for (const g of granted) ids.add(g.id);
  return [...ids];
}

/** Exige alguno de estos permisos (se aplica en el servidor, no solo escondiendo botones). */
export const requireAccess = (...need: Access[]) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const have = await accessFor(c.get("user"));
    if (!need.some((a) => have.includes(a))) throw new HTTPException(403, { message: "No tenés permiso para esto" });
    await next();
  });

/** Deja constancia de una acción de moderación. */
export async function logAction(actorId: string | null, action: string, targetId: string | null, details?: string | null, writer: Pick<typeof db, "insert"> = db) {
  await writer.insert(modAction).values({ id: crypto.randomUUID(), actorId, action, targetId, details: details ?? null });
}

/** Varias acciones de la misma persona en un solo insert (por ejemplo, una tanda de fotos). */
export async function logActions(actorId: string, actions: { action: string; targetId: string }[], writer: Pick<typeof db, "insert"> = db) {
  if (actions.length) await writer.insert(modAction).values(actions.map((a) => ({ id: crypto.randomUUID(), actorId, ...a })));
}

export async function grant(userId: string, perms: StaffPermission[], by: string) {
  await db.delete(staffPermission).where(eq(staffPermission.userId, userId));
  if (perms.length) await db.insert(staffPermission).values(perms.map((p) => ({ userId, permission: p, grantedBy: by })));
}


/**
 * Aviso discreto (push) a quienes tienen un permiso. No dice quién ni por qué.
 * Cada persona del equipo lo puede apagar (aviso "moderacion"); lo pendiente se sigue viendo en el panel.
 * ownersAlways: lo urgente (menores de edad, suspensiones preventivas). A la administración general le llega como
 * "moderacion_urgente", un aviso aparte que también puede apagar, aunque haya apagado el resto de moderación.
 */
export async function notifyStaff(
  p: StaffPermission,
  msg: { title: string; body: string; url: string; tag: string },
  { ownersAlways = false }: { ownersAlways?: boolean } = {},
) {
  const owners = ownersAlways ? new Set(await ownerIds()) : new Set<string>();
  for (const id of await staffIdsWith(p)) {
    pushTo(id, { ...msg, kind: owners.has(id) ? "moderacion_urgente" : "moderacion" }).catch(() => {});
  }
}
