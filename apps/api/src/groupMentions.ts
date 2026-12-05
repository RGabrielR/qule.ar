import { endsGroupMention, MAX_GROUP_MENTIONS, startsGroupMention, type GroupMention } from "@mortero/shared/groupMentions";
import { and, asc, eq, exists, inArray, isNull, ne, notExists, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "./db/index.js";
import { authorsFor } from "./lib.js";
import { profileNameMatches } from "./profileNameSearch.js";

const { block, group, groupMember, profile } = schema;

export const groupMentionsInput = z.array(z.object({
  userId: z.string().min(1).max(128),
  start: z.number().int().min(0).max(1000),
  end: z.number().int().min(1).max(1000),
})).max(MAX_GROUP_MENTIONS).optional();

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

export async function searchGroupMentions(groupId: string, userId: string, query: string) {
  const members = await mentionableMembers()
    .where(and(mentionableConditions(groupId, userId), query ? profileNameMatches(query) : undefined))
    .orderBy(query ? asc(profile.displayName) : asc(groupMember.joinedAt), asc(groupMember.userId))
    .limit(6);
  const authors = await authorsFor(members.map(({ id }) => id));
  return members.map(({ id, name }) => ({ id, name, photo: authors.get(id)?.photo ?? null }));
}

/** Comprueba el destinatario y el tramo de texto antes de guardar la mención. */
export async function validateGroupMentions(groupId: string, userId: string, body: string, input: GroupMention[] = []) {
  if (!input.length) return [];
  const members = await mentionableMembers()
    .where(and(
      mentionableConditions(groupId, userId), hasGroupMembership(groupId, userId),
      inArray(groupMember.userId, input.map((m) => m.userId)),
    ));
  const names = new Map(members.map(({ id, name }) => [id, name]));
  const valid: GroupMention[] = [];
  for (const mention of [...input].sort((a, b) => a.start - b.start)) {
    const name = names.get(mention.userId);
    if (!name || mention.start < (valid.at(-1)?.end ?? 0) || mention.end > body.length) continue;
    if (!startsGroupMention(body, mention.start) || !endsGroupMention(body, mention.end)) continue;
    if (body.slice(mention.start, mention.end) === `@${name}`) valid.push(mention);
  }
  return valid;
}
