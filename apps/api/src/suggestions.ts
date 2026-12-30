// Buzón de sugerencias: la gente avisa de errores y propone mejoras sin salir de la app ni tener cuenta en GitHub.
//
// - No se guarda quién lo mandó: la tabla no tiene ninguna columna que lo diga. El límite de envíos se cuenta en memoria.
// - Nada se publica solo. El repositorio es público y en un texto libre puede haber nombres, teléfonos o una falla de
//   seguridad, así que lo lee el equipo de moderación, y solo quien tiene el permiso "suggestions" lo edita si hace
//   falta y lo publica, lo pasa a devs (ver devs.ts) o lo descarta.
// - Al publicarlo se abre una discusión en GitHub y el texto original se borra de la base.
import { SUGGESTION_LABELS, type SuggestionKind } from "@mortero/shared/suggestions";
import { and, asc, desc, eq, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { db, schema } from "./db/index.js";
import { env } from "./env.js";
import { newId } from "./lib.js";

const { suggestion } = schema;

/** Si el servidor se corta justo mientras publica, después de este tiempo se puede volver a intentar. */
const CLAIM_MS = 5 * 60_000;
const GITHUB_TIMEOUT_MS = 10_000;
const PAGE = 50;
export const MAX_LISTED = 1000;

export const githubReady = () => Boolean(env.SUGGESTIONS_GITHUB_TOKEN);

export async function addSuggestion(kind: SuggestionKind, body: string, aiNotice = false) {
  await db.insert(suggestion).values({ id: newId(), kind, body, aiNotice });
}

/**
 * Lo que falta revisar (lo más viejo primero) y lo último que se publicó. "Ver más" pide la lista de nuevo con un
 * límite más grande: así, si alguien publica o descarta mientras tanto, no se saltea ninguna.
 */
export async function listSuggestions(limit = PAGE) {
  const [waiting, [count], published] = await Promise.all([
    db.select({ id: suggestion.id, kind: suggestion.kind, body: suggestion.body, aiNotice: suggestion.aiNotice, createdAt: suggestion.createdAt }).from(suggestion)
      .where(pending()).orderBy(asc(suggestion.createdAt), asc(suggestion.id)).limit(limit),
    db.select({ n: sql<number>`count(*)::int` }).from(suggestion).where(pending()),
    db.select({ id: suggestion.id, title: suggestion.title, url: suggestion.url, publishedAt: suggestion.publishedAt }).from(suggestion)
      .where(isNotNull(suggestion.publishedAt)).orderBy(desc(suggestion.publishedAt)).limit(10),
  ]);
  return { pending: waiting, total: count!.n, published };
}

/** Borra una sugerencia sin publicar ni pasar a devs. */
export async function discardSuggestion(id: string) {
  const [gone] = await db.delete(suggestion).where(and(eq(suggestion.id, id), pending(), claimable()))
    .returning({ id: suggestion.id });
  return Boolean(gone);
}

/** Falta revisarla: ni publicada ni pasada a devs. */
const pending = () => and(isNull(suggestion.publishedAt), isNull(suggestion.devAt));
const claimable = () => or(isNull(suggestion.claimedAt), lt(suggestion.claimedAt, new Date(Date.now() - CLAIM_MS)));

export type Publisher = (title: string, body: string) => Promise<string>;

/**
 * La pasa a devs con el texto que dejó quien la revisó. "gone" si ya no estaba para revisar; "no-notice" si quien la
 * mandó no vio el aviso de que la puede leer una IA (son las de antes del aviso o de una app sin actualizar).
 */
export async function passToDevs(id: string, title: string, body: string) {
  const [row] = await db.update(suggestion).set({ title: stripInvisible(title), body: stripInvisible(body), devAt: new Date() })
    .where(and(eq(suggestion.id, id), pending(), claimable(), eq(suggestion.aiNotice, true)))
    .returning({ id: suggestion.id });
  if (row) return "ok" as const;
  const [old] = await db.select({ id: suggestion.id }).from(suggestion).where(and(eq(suggestion.id, id), pending(), eq(suggestion.aiNotice, false)));
  return old ? "no-notice" as const : "gone" as const;
}

/** Publica en GitHub. null si no existe, ya se publicó o la está publicando otra persona del equipo. */
export async function publishSuggestion(id: string, title: string, text: string, publish: Publisher = createDiscussion) {
  // Primero se reserva, así dos personas que tocan Publicar a la vez no abren dos discusiones
  const [row] = await db.update(suggestion).set({ claimedAt: new Date() })
    .where(and(eq(suggestion.id, id), pending(), claimable()))
    .returning({ kind: suggestion.kind });
  if (!row) return null;
  let url: string;
  try {
    url = await publish(title, discussionBody(row.kind as SuggestionKind, text));
  } catch (e) {
    await db.update(suggestion).set({ claimedAt: null }).where(eq(suggestion.id, id));
    throw e;
  }
  await db.update(suggestion).set({ title, url, body: null, publishedAt: new Date() }).where(eq(suggestion.id, id));
  return url;
}

/**
 * Saca lo que no se ve: caracteres invisibles o de dirección, etiquetas Unicode y códigos de control (que en una
 * terminal pueden borrar o disfrazar texto). Ahí se pueden esconder instrucciones para una IA.
 */
export function stripInvisible(text: string) {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF\u{E0000}-\u{E007F}]/gu, "");
}

/**
 * Deja el texto como texto: que no arme títulos, imágenes ni HTML, que no mencione a nadie (@alguien le manda un aviso
 * a esa persona) y que no se enganche con otros issues (#12). El comentario vacío corta la mención sin verse.
 */
export function plainForGithub(text: string) {
  return stripInvisible(text)
    .replace(/[\\`*_[\]<>|~!&#]/g, "\\$&")
    .replace(/@|\\#/g, "$&<!-- -->");
}

export function discussionBody(kind: SuggestionKind, text: string) {
  const quote = plainForGithub(text).split("\n").map((line) => `> ${line}`).join("\n");
  return `**${SUGGESTION_LABELS[kind]}**\n\n${quote}\n\n---\n*Llegó por el buzón de sugerencias de la app, que no guarda quién lo manda.*`;
}

async function github<T>(query: string, variables: Record<string, string>): Promise<T> {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { authorization: `Bearer ${env.SUGGESTIONS_GITHUB_TOKEN}`, "content-type": "application/json", "user-agent": "qule.ar" },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
  });
  const json = await res.json().catch(() => null) as { data?: T; errors?: { type?: string }[] } | null;
  // Solo el código: la respuesta puede repetir el texto, que no tiene que quedar en los logs
  if (!res.ok || json?.errors || !json?.data) throw new Error(`GitHub respondió ${res.status} ${json?.errors?.[0]?.type ?? ""}`.trim());
  return json.data;
}

const createDiscussion: Publisher = async (title, body) => {
  const [owner, name] = env.SUGGESTIONS_GITHUB_REPO.split("/");
  const { repository } = await github<{ repository: { id: string; discussionCategory: { id: string } | null } }>(
    `query($owner: String!, $name: String!, $slug: String!) {
      repository(owner: $owner, name: $name) { id discussionCategory(slug: $slug) { id } }
    }`,
    { owner, name, slug: env.SUGGESTIONS_GITHUB_CATEGORY },
  );
  if (!repository.discussionCategory) throw new Error("No existe esa categoría de discusiones en GitHub");
  const { createDiscussion: created } = await github<{ createDiscussion: { discussion: { url: string } } }>(
    `mutation($repo: ID!, $category: ID!, $title: String!, $body: String!) {
      createDiscussion(input: { repositoryId: $repo, categoryId: $category, title: $title, body: $body }) { discussion { url } }
    }`,
    { repo: repository.id, category: repository.discussionCategory.id, title, body },
  );
  return created.discussion.url;
};
