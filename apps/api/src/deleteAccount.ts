import { eq } from "drizzle-orm";
import { db, schema } from "./db/index.js";
import { holdOnDeletion } from "./legalHold.js";
import { deleteImageUnlessEvidence } from "./moderation.js";
import { paraYaKeys } from "./paraYa.js";
import { keepEvidence } from "./suspension.js";

const { directMessage, photo, profile, user } = schema;

/**
 * Borra la cuenta y todo lo asociado. No se puede deshacer.
 * La usan "Borrar mi cuenta" y el pedido de supresión que la administración resuelve desde Personas.
 * Lo que sea prueba de un reporte queda guardado para moderación (Ley 25.326, art. 16 inc. 5). Si hay un reporte urgente,
 * además se conservan los datos para identificar a la persona y la charla con quien la reportó (ver legalHold.ts).
 */
export async function deleteAccount(userId: string) {
  await keepEvidence(userId, { urgentOnly: true });
  const photos = await db.select().from(photo).where(eq(photo.userId, userId));
  const dmPhotos = await db.select().from(directMessage).where(eq(directMessage.senderId, userId));
  const readyPhotos = await paraYaKeys(userId);
  const groupAttachments = await db.transaction(async (tx) => {
    await tx.select({ id: profile.userId }).from(profile).where(eq(profile.userId, userId)).for("update");
    const files = await tx.select({ photo: schema.groupMessage.photoKey, audio: schema.groupMessage.audioKey }).from(schema.groupMessage)
      .where(eq(schema.groupMessage.userId, userId));
    await holdOnDeletion(tx, userId); // en la misma transacción: si no se pudo conservar, no se borra
    await tx.delete(user).where(eq(user.id, userId)); // en cascada: perfil, fotos, mensajes, sesiones, etc.
    return files;
  });
  for (const key of readyPhotos) await deleteImageUnlessEvidence(key);
  for (const { photo, audio } of groupAttachments) {
    if (photo) await deleteImageUnlessEvidence(photo);
    if (audio) await deleteImageUnlessEvidence(audio);
  }
  for (const p of photos) {
    await deleteImageUnlessEvidence(p.key);
    if (p.posterKey) await deleteImageUnlessEvidence(p.posterKey);
  }
  for (const m of dmPhotos) if (m.photoKey) await deleteImageUnlessEvidence(m.photoKey);
}
