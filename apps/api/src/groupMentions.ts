import { endsGroupMention, GROUP_EVERYONE_MENTION, MAX_GROUP_MENTIONS, startsGroupMention, type GroupMention } from "@mortero/shared/groupMentions";
import { and, asc, count, eq, exists, gt, gte, inArray, isNull, ne, notExists, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "./db/index.js";
import { authorsFor } from "./lib.js";
import { profileNameMatches } from "./profileNameSearch.js";

const { block, group, groupMember, groupMentionRecipient, groupMessage, profile } = schema;

const EVERYONE_LIMIT = 20;
const ANY_MEMBER_LIMIT = 100;
const LARGE_GROUP_LIMIT = 1000;

type MentionGroup = { id: string; isGeneral: boolean };

const mentionRangeInput = {
  start: z.number().int().min(0).max(1000),
  end: z.number().int().min(1).max(1000),
};

export const groupMentionsInput = z.array(z.union([
  z.strictObject({ ...mentionRangeInput, userId: z.string().min(1).max(128) }),
  z.strictObject({ ...mentionRangeInput, everyone: z.literal(true) }),
])).max(MAX_GROUP_MENTIONS).optional();

/** Para decidir la regla alcanza con saber si llegamos a 1001 integrantes. */
async function mentionPolicy(g: MentionGroup) {
  if (g.isGeneral) return { recentMinutes: 15, everyone: false };
  const sample = db.select({ id: groupMember.userId }).from(groupMember)
    .where(eq(groupMember.groupId, g.id)).limit(LARGE_GROUP_LIMIT + 1).as("sample");
  const [{ size }] = await db.select({ size: count() }).from(sample);
  return {
    recentMinutes: size > LARGE_GROUP_LIMIT ? 15 : size >= ANY_MEMBER_LIMIT ? 60 : null,
    everyone: size < EVERYONE_LIMIT,
  };
}

export function groupIsSmallEnoughForEveryone(groupId: string) {
  return notExists(db.select({ one: sql`1` }).from(groupMember)
    .where(eq(groupMember.groupId, groupId)).limit(1).offset(EVERYONE_LIMIT - 1));
}

function recentMentionAuthors(groupId: string, minutes: number | null) {
  if (minutes === null) return;
  // El índice por grupo, estado y fecha acota la búsqueda aun en General.
  const since = new Date(Date.now() - minutes * 60_000);
  const authors = db.selectDistinct({ id: groupMessage.userId }).from(groupMessage)
    .where(and(eq(groupMessage.groupId, groupId), eq(groupMessage.status, "published"), gte(groupMessage.scheduledAt, since)));
  return inArray(groupMember.userId, authors);
}

export function noGroupMemberBlock(userId: string) {
  return and(
    notExists(db.select({ one: sql`1` }).from(block)
      .where(and(eq(block.blockerId, userId), eq(block.blockedId, groupMember.userId)))),
    notExists(db.select({ one: sql`1` }).from(block)
      .where(and(eq(block.blockerId, groupMember.userId), eq(block.blockedId, userId)))),
  );
}

export function hasGroupMembership(groupId: string, userId: string) {
  return exists(db.select({ one: sql`1` }).from(groupMember)
    .where(and(eq(groupMember.groupId, groupId), eq(groupMember.userId, userId))));
}

function mentionableMembers() {
  return db.select({ id: profile.userId, name: profile.displayName })
    .from(groupMember)
    .innerJoin(profile, eq(profile.userId, groupMember.userId))
    .innerJoin(group, eq(group.id, groupMember.groupId));
}

function mentionableConditions(groupId: string, userId: string) {
  return and(
    eq(groupMember.groupId, groupId), isNull(group.removedAt), ne(groupMember.userId, userId),
    isNull(profile.suspendedAt), noGroupMemberBlock(userId),
  );
}

export async function searchGroupMentions(g: MentionGroup, userId: string, query: string) {
  const policy = await mentionPolicy(g);
  const members = await mentionableMembers()
    .where(and(
      mentionableConditions(g.id, userId),
      recentMentionAuthors(g.id, policy.recentMinutes),
      query ? profileNameMatches(query) : undefined,
    ))
    .orderBy(query ? asc(profile.displayName) : asc(groupMember.joinedAt), asc(groupMember.userId))
    .limit(6);
  const authors = await authorsFor(members.map(({ id }) => id));
  return {
    members: members.map(({ id, name }) => ({ id, name, photo: authors.get(id)?.photo ?? null })),
    everyone: policy.everyone,
  };
}

/** Comprueba el destinatario y el tramo de texto antes de guardar la mención. */
export async function validateGroupMentions(g: MentionGroup, userId: string, body: string, input: GroupMention[] = []) {
  if (!input.length) return [];
  const policy = await mentionPolicy(g);
  const directIds = input.flatMap((mention) => "userId" in mention ? [mention.userId] : []);
  const members = directIds.length ? await mentionableMembers()
    .where(and(
      mentionableConditions(g.id, userId), hasGroupMembership(g.id, userId),
      recentMentionAuthors(g.id, policy.recentMinutes), inArray(groupMember.userId, directIds),
    )) : [];
  const names = new Map(members.map(({ id, name }) => [id, name]));
  const valid: GroupMention[] = [];
  let everyone = false;
  for (const mention of [...input].sort((a, b) => a.start - b.start)) {
    if (mention.start < (valid.at(-1)?.end ?? 0) || mention.end > body.length) continue;
    if (!startsGroupMention(body, mention.start) || !endsGroupMention(body, mention.end)) continue;
    const label = body.slice(mention.start, mention.end);
    if ("everyone" in mention) {
      if (policy.everyone && !everyone && label === GROUP_EVERYONE_MENTION) {
        valid.push(mention);
        everyone = true;
      }
    } else {
      const name = names.get(mention.userId);
      if (name && label === `@${name}`) valid.push(mention);
    }
  }
  return valid;
}

/** Como mucho tantas menciones sin leer por grupo: alcanzan para el botón de @ del chat. */
const MAX_UNREAD_MENTIONS = 20;

/**
 * Los mensajes que me mencionan y todavía no leí, por grupo y del más viejo al más nuevo. Sale de la tabla chica
 * de menciones (índice por persona y fecha), sin recorrer group_message.
 */
export async function unreadGroupMentions(userId: string) {
  const rows = await db.select({ groupId: groupMentionRecipient.groupId, messageId: groupMentionRecipient.messageId })
    .from(groupMentionRecipient)
    .innerJoin(groupMember, and(eq(groupMember.groupId, groupMentionRecipient.groupId), eq(groupMember.userId, groupMentionRecipient.userId)))
    .innerJoin(groupMessage, eq(groupMessage.id, groupMentionRecipient.messageId))
    .where(and(
      eq(groupMentionRecipient.userId, userId), gt(groupMentionRecipient.at, groupMember.lastReadAt),
      eq(groupMessage.status, "published"),
    ))
    .orderBy(asc(groupMentionRecipient.at))
    .limit(500);
  const byGroup = new Map<string, string[]>();
  for (const { groupId, messageId } of rows) {
    const list = byGroup.get(groupId) ?? [];
    if (list.length < MAX_UNREAD_MENTIONS) list.push(messageId);
    byGroup.set(groupId, list);
  }
  return byGroup;
}
