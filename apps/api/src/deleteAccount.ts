import { eq } from "drizzle-orm";
import { db, schema } from "./db/index.js";
import { ageDocumentKeys } from "./ageDocument.js";
import { deleteImageUnlessEvidence } from "./moderation.js";
import { paraYaKeys } from "./paraYa.js";
import { deleteAgeDocument } from "./storage.js";

const { directMessage, photo, profile, user } = schema;

/**
 * Borra la cuenta y todo lo asociado. No se puede deshacer.
 * La usan "Borrar mi cuenta" y el pedido de supresión que la administración resuelve desde Personas.
 * Lo que sea prueba de un reporte queda guardado para moderación (Ley 25.326, art. 16 inc. 5).
 */
export async function deleteAccount(userId: string) {
  const photos = await db.select().from(photo).where(eq(photo.userId, userId));
  const dmPhotos = await db.select().from(directMessage).where(eq(directMessage.senderId, userId));
  const readyPhotos = await paraYaKeys(userId);
  const documents = await ageDocumentKeys(userId);
  const groupAttachments = await db.transaction(async (tx) => {
    await tx.select({ id: profile.userId }).from(profile).where(eq(profile.userId, userId)).for("update");
    const files = await tx.select({ photo: schema.groupMessage.photoKey, audio: schema.groupMessage.audioKey }).from(schema.groupMessage)
      .where(eq(schema.groupMessage.userId, userId));
    await tx.delete(user).where(eq(user.id, userId)); // en cascada: perfil, fotos, mensajes, sesiones, etc.
    return files;
  });
  for (const key of documents) {
    if (!(await deleteAgeDocument(key))) console.error("No se pudo borrar un documento de edad de una cuenta borrada", key);
  }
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
