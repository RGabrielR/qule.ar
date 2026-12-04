// Los Wrapped de qule.ar: una votación de 24 horas con categorías elegidas por la comunidad (ver @mortero/shared/wrapped).
//
// El voto es secreto para la app y para el equipo: wrapped_ballot guarda que votaste en una categoría (para que nadie
// vote dos veces) y wrapped_tally suma el voto a la opción, sin quién lo dio. Ninguna pantalla, ruta ni consulta de la
// app une a una persona con lo que votó. Por eso tampoco se puede cambiar el voto.
import { and, eq, sql } from "drizzle-orm";
import { WRAPPED, wrappedPhase, wrappedReady, type WrappedEdition } from "@mortero/shared/wrapped";
import { db, schema } from "./db/index.js";

const { wrappedBallot, wrappedTally } = schema;

export type WrappedState = {
  edition: string;
  endsAt: string;
  categories: WrappedEdition["categories"];
  /** Las categorías en las que ya votaste (no qué votaste: eso no se guarda). */
  voted: string[];
};

/**
 * Lo que ve cada persona mientras se vota. Fuera de esas 24 horas (o si faltan las opciones) es null y no se
 * consulta la base: así el resto del año no cuesta nada.
 */
export async function wrappedState(userId: string, now = Date.now(), edition: WrappedEdition = WRAPPED): Promise<WrappedState | null> {
  if (!wrappedReady(edition) || wrappedPhase(edition, now) !== "open") return null;
  const voted = await db.select({ categoryId: wrappedBallot.categoryId }).from(wrappedBallot)
    .where(and(eq(wrappedBallot.edition, edition.id), eq(wrappedBallot.userId, userId)));
  return { edition: edition.id, endsAt: edition.endsAt, categories: edition.categories, voted: voted.map((v) => v.categoryId) };
}

/** Los votos de cada opción, para anunciar los resultados. Solo para administración (ver routes/wrapped.ts). */
export async function wrappedResults(edition: WrappedEdition = WRAPPED) {
  const rows = await db.select().from(wrappedTally).where(eq(wrappedTally.edition, edition.id));
  const results: Record<string, Record<string, number>> = {};
  for (const r of rows) (results[r.categoryId] ??= {})[r.optionId] = r.votes;
  return results;
}

export type VoteResult = "ok" | "already" | "closed" | "invalid";

/** Un voto por persona y categoría. No se puede cambiar: el voto no queda unido a la persona. */
export async function voteWrapped(userId: string, categoryId: string, optionId: string, now = Date.now(), edition: WrappedEdition = WRAPPED): Promise<VoteResult> {
  if (!wrappedReady(edition)) return "invalid";
  const category = edition.categories.find((c) => c.id === categoryId);
  if (!category?.options.some((o) => o.id === optionId)) return "invalid";
  if (wrappedPhase(edition, now) !== "open") return "closed";
  return db.transaction(async (tx) => {
    const [ballot] = await tx.insert(wrappedBallot).values({ edition: edition.id, categoryId, userId })
      .onConflictDoNothing().returning({ userId: wrappedBallot.userId });
    if (!ballot) return "already";
    await tx.insert(wrappedTally).values({ edition: edition.id, categoryId, optionId, votes: 1 })
      .onConflictDoUpdate({
        target: [wrappedTally.edition, wrappedTally.categoryId, wrappedTally.optionId],
        set: { votes: sql`${wrappedTally.votes} + 1` },
      });
    return "ok";
  });
}
