import { eq } from "drizzle-orm";
import { db, schema } from "./db/index.js";
import { deleteImageUnlessEvidence } from "./moderation.js";
import { paraYaKeys } from "./paraYa.js";
import { forgetSessions } from "./sessionCache.js";
import { sweepSignupBlocks } from "./signupBlock.js";

const { directMessage, photo, profile, story, user } = schema;

/**
 * Borra la cuenta y todo lo asociado. No se puede deshacer.
 * La usan "Borrar mi cuenta" y el pedido de supresión que la administración resuelve desde Personas.
 * Lo que sea prueba de un reporte queda guardado para moderación (Ley 25.326, art. 16 inc. 5).
 */
export async function deleteAccount(userId: string) {
  // Si quedó algún bloqueo de registro de una suspensión que ya se levantó, que no quede para siempre sin dueño
  await sweepSignupBlocks(userId).catch((e) => console.error("sweepSignupBlocks", e));
  const photos = await db.select().from(photo).where(eq(photo.userId, userId));
  const dmPhotos = await db.select().from(directMessage).where(eq(directMessage.senderId, userId));
  const stories = await db.select({ key: story.key }).from(story).where(eq(story.authorId, userId));
  const readyPhotos = await paraYaKeys(userId);
  const groupAttachments = await db.transaction(async (tx) => {
    await tx.select({ id: profile.userId }).from(profile).where(eq(profile.userId, userId)).for("update");
    const files = await tx.select({ photo: schema.groupMessage.photoKey, audio: schema.groupMessage.audioKey }).from(schema.groupMessage)
      .where(eq(schema.groupMessage.userId, userId));
    await tx.delete(user).where(eq(user.id, userId)); // en cascada: perfil, fotos, mensajes, sesiones, etc.
    return files;
  });
  forgetSessions(userId);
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
  for (const s of stories) await deleteImageUnlessEvidence(s.key);
}
